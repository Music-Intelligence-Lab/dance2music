"""Build offline Magenta helpers. Live sessions never call this module."""

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

from magenta_assets import (
    DEFAULT_ROOT,
    Descriptor,
    manifest,
    mrt3_assets,
    mrt3_manifest,
    prepare_mrt3_assets,
    sha256,
    valid,
    verify,
    verify_mrt3,
)
from magenta_assets import prepare as prepare_assets
from magenta_runtime import MagentaRuntime, Mrt3Runtime


def _cmake(root: Path, lock: Descriptor) -> str:
    environment = root / "tools"
    local = environment / "bin/cmake"
    if os.access(local, os.X_OK):
        return str(local)
    if found := shutil.which("cmake"):
        return found
    python = environment / "bin/python"
    if not python.exists():
        subprocess.run([sys.executable, "-m", "venv", str(environment)], check=True)
    tools = lock["build_tools"]
    subprocess.run(
        [
            str(python),
            "-m",
            "pip",
            "install",
            "cmake==" + tools["cmake"],
            "ninja==" + tools["ninja"],
        ],
        check=True,
    )
    return str(local)


def _share_musiccoca(source: Path, destination: Path) -> None:
    """Reuse individually verified MRT2 resources, even for a read-only external installation."""
    if source.resolve() == destination.resolve():
        return
    for asset in mrt3_assets():
        if asset["path"].startswith("resources/musiccoca/"):
            current, target = source / asset["path"], destination / asset["path"]
            if not valid(target, asset) and valid(current, asset):
                target.parent.mkdir(parents=True, exist_ok=True)
                link = target.with_name(target.name + ".link")
                link.unlink(missing_ok=True)
                link.symlink_to(current.resolve())
                link.replace(target)


def _install(
    runtime: MagentaRuntime, asset_root: Path | None, cmake: str | None, jobs: int, rebuild: bool
) -> Descriptor:
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise RuntimeError("Native Magenta requires Apple Silicon macOS 14 or later.")
    root = runtime.root
    root.mkdir(parents=True, exist_ok=True)
    receipt = root / runtime.receipt
    if not rebuild:
        try:
            _, installed_assets, installed = runtime.installation()
        except (OSError, ValueError, RuntimeError, KeyError):
            pass  # An absent, outdated, or corrupt installation needs preparation.
        else:
            if asset_root is None or Path(asset_root).resolve() == installed_assets.resolve():
                print(f"{runtime.name} helper and models verified. Reusing existing installation.")
                return installed

    if isinstance(runtime, Mrt3Runtime):
        lock = mrt3_manifest()
        # Keep new downloads inside the project, even if MRT2 used an external cache.
        asset_root = Path(asset_root or root).resolve()
        if verify_mrt3(asset_root):
            other = root / MagentaRuntime.receipt
            if other.exists():
                _share_musiccoca(Path(json.loads(other.read_text())["asset_root"]), asset_root)
            prepare_mrt3_assets(asset_root)
        targets = ["mrt3_helper"]
    else:
        lock = manifest()
        if asset_root is None:
            existing = Path.home() / "Documents/Magenta/magenta-rt-v2"
            asset_root = existing if existing.is_dir() and not verify(existing) else root
        asset_root = Path(asset_root).resolve()
        if verify(asset_root):
            prepare_assets(asset_root)
        targets = ["mrt2_helper", "mrt2_probe"]

    cmake = cmake or _cmake(root, lock)
    helper = root / runtime.binary
    source, build = runtime.manifest_path.parent, helper.parent
    receipt.unlink(missing_ok=True)
    print(f"Building the native {runtime.name} helper for offline use...", flush=True)
    configure = [cmake, "-S", str(source), "-B", str(build), "-DCMAKE_BUILD_TYPE=Release"]
    if not (build / "CMakeCache.txt").exists() and shutil.which("ninja"):
        configure.extend(["-G", "Ninja"])
    subprocess.run(configure, check=True)
    subprocess.run(
        [cmake, "--build", str(build), "--target", *targets, "-j", str(jobs)], check=True
    )
    installed = {
        "schema": 1,
        "asset_root": str(asset_root),
        "manifest_sha256": sha256(runtime.manifest_path),
        "helper_sha256": sha256(helper),
        "upstream": lock["upstream"],
        "metallib_sha256": sha256(build / "mlx.metallib"),
        "models": {k: v for k, v in lock["models"].items() if k != "assets"},
        "native_sources": {name: sha256(source / name) for name in runtime.sources},
        "native_acceptance": "Requires separate native and real-time Live acceptance tests",
    }
    if "embedding.patch" in runtime.sources:
        installed["bridge_sha256"] = sha256(source / "embedding.patch")
    partial = receipt.with_suffix(".part")
    partial.write_text(json.dumps(installed, indent=2) + "\n")
    partial.replace(receipt)
    print(f"{runtime.name} helper and models installed and verified.")
    return installed


def prepare(
    root: Path = DEFAULT_ROOT,
    asset_root: Path | None = None,
    cmake: str | None = None,
    jobs: int = 8,
    rebuild: bool = False,
) -> Descriptor:
    """Prepare the original Base and Small MRT2 scene."""
    return _install(MagentaRuntime(Path(root).resolve()), asset_root, cmake, jobs, rebuild)


def prepare_mrt3(
    root: Path = DEFAULT_ROOT,
    asset_root: Path | None = None,
    cmake: str | None = None,
    jobs: int = 8,
    rebuild: bool = False,
) -> Descriptor:
    """Prepare the separate MRT3 Base audio-to-audio helper."""
    return _install(Mrt3Runtime(Path(root).resolve()), asset_root, cmake, jobs, rebuild)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--cmake")
    parser.add_argument("--jobs", type=int, default=8)
    parser.add_argument("--rebuild", action="store_true", help="Force rebuilding even if verified")
    parser.add_argument("--mrt3", action="store_true", help="Prepare MRT3 instead of MRT2")
    args = parser.parse_args()
    installer = prepare_mrt3 if args.mrt3 else prepare
    installer(args.root, args.assets, args.cmake, args.jobs, rebuild=args.rebuild)
