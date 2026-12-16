"""Offline preparation and transport checks without a GPU, downloads or audio devices."""

import io
import json
import struct
from pathlib import Path
from unittest.mock import patch

import pytest

import live
import magenta_assets as assets
import magenta_install as install
from magenta_runtime import MagentaRuntime, Mrt3Runtime


def test_offline_opt_out_and_default() -> None:
    with (
        patch.object(live, "prepare_browser_assets"),
        patch.object(live, "prepare_scene_assets"),
        patch.object(live, "prepare_piano_assets"),
        patch.object(install, "prepare") as scene,
        patch.object(install, "prepare_mrt3") as accompaniment,
    ):
        live.offline(magenta=False)
        scene.assert_not_called()
        accompaniment.assert_not_called()
        live.offline()
        scene.assert_called_once_with()
        accompaniment.assert_called_once_with()


def test_model_pins_are_compatible() -> None:
    existing = {item["path"]: item for item in assets.assets()}
    current = {item["path"]: item for item in assets.mrt3_assets()}
    common = set(existing) & set(current)
    assert len(common) == 6
    for name in common:
        assert name.startswith("resources/musiccoca/")
        assert current[name] == existing[name]
    assert set(current) - common == {
        "models/mrt3_base/mrt3_base.mlxfn",
        "models/mrt3_base/mrt3_base_state.safetensors",
        "resources/spectrostream/spectrostream_encoder_step.mlxfn",
        "resources/spectrostream/spectrostream_encoder_step_state.safetensors",
    }
    assert len(assets.mrt3_manifest()["models"]["revision"]) == 40


def test_mrt3_reuses_external_resources_and_checks_own_shader(tmp_path: Path) -> None:
    shared = Path("resources/musiccoca/mapper.tflite")
    external = tmp_path / "existing"
    original = external / shared
    original.parent.mkdir(parents=True)
    original.write_bytes(b"data")
    receipt = tmp_path / MagentaRuntime.receipt
    old = json.dumps({"asset_root": str(external)})
    receipt.write_text(old)
    descriptor = {"bytes": 4, "sha256": assets.sha256(original)}
    files = [dict(descriptor, path=str(name)) for name in (shared, "models/new")]
    runtime = Mrt3Runtime(tmp_path)
    binary = tmp_path / runtime.binary
    binary.parent.mkdir()
    binary.write_bytes(b"helper")
    shader = binary.with_name("mlx.metallib")
    shader.write_bytes(b"shader")
    with (
        patch.object(assets, "mrt3_assets", return_value=files),
        patch.object(install, "mrt3_assets", return_value=files),
        patch.object(assets.urllib.request, "urlopen", return_value=io.BytesIO(b"data")) as get,
        patch.object(install.platform, "system", return_value="Darwin"),
        patch.object(install.platform, "machine", return_value="arm64"),
        patch.object(install.subprocess, "run") as build,
    ):
        installed = install.prepare_mrt3(tmp_path, cmake="cmake")
        get.assert_called_once()
        assert "magenta-realtime-3/resolve/" in get.call_args.args[0]
        assert (tmp_path / shared).samefile(original)
        assert build.call_count == 2
        assert install.prepare_mrt3(tmp_path) == installed
        assert build.call_count == 2
        assert receipt.read_text() == old
        shader.write_bytes(b"tamper")
        with pytest.raises(RuntimeError, match="MRT3 Metal shader"):
            runtime.installation()
        shader.write_bytes(b"shader")
        (tmp_path / "models/new").write_bytes(b"evil")
        with pytest.raises(RuntimeError, match="MRT3 assets"):
            runtime.installation()
        get.assert_called_once()


def test_stream_boundaries_and_isolation(tmp_path: Path) -> None:
    scene, backing = MagentaRuntime(tmp_path), Mrt3Runtime(tmp_path)
    assert scene.token != backing.token
    assert scene.lock is not backing.lock
    with pytest.raises(RuntimeError, match="MRT3 is not installed"):
        backing.installation()

    def block(frames: int = 1920, time: float = 125.25, rate: int = 48000) -> bytes:
        return struct.pack("<4sIIIdII", b"D2M3", 1, 2, 3, time, rate, frames) + bytes(frames * 8)

    assert backing.check_pcm(block(), 1, 2)
    assert not scene.check_pcm(block(), 1, 2)
    assert not backing.check_pcm(block(), 1, 3)
    assert not backing.check_pcm(block(), 2, 2)
    for malformed in (
        block(960),
        block(1921),
        block()[:-1],
        block(time=float("nan")),
        block(rate=44100),
    ):
        with pytest.raises(ValueError):
            backing.check_pcm(malformed, 1, 2)
    backing.stop(shutdown=True)
    assert backing.closing and not scene.closing
