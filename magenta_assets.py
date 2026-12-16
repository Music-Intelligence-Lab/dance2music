"""Pinned Magenta downloads for explicit offline setup. Verification never uses the network."""

import argparse
import hashlib
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
LOCK = ROOT / "native/magenta/manifest.lock.json"
MRT3_LOCK = ROOT / "native/mrt3/manifest.lock.json"
DEFAULT_ROOT = ROOT / ".magenta"
Descriptor = dict[str, Any]


def manifest() -> Descriptor:
    return json.loads(LOCK.read_text())


def mrt3_manifest() -> Descriptor:
    return json.loads(MRT3_LOCK.read_text())


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def assets(model: str = "both") -> list[Descriptor]:
    return [
        a
        for a in manifest()["models"]["assets"]
        if model == "both"
        or not a["path"].startswith("models/")
        or a["path"].startswith(f"models/mrt2_{model}/")
    ]


def mrt3_assets() -> list[Descriptor]:
    return mrt3_manifest()["models"]["assets"]


def valid(path: Path, asset: Descriptor) -> bool:
    return (
        path.is_file() and path.stat().st_size == asset["bytes"] and sha256(path) == asset["sha256"]
    )


def verify(root: Path = DEFAULT_ROOT, model: str = "both") -> list[str]:
    """Return missing/corrupt MRT2 assets, including files with the correct size."""
    return [a["path"] for a in assets(model) if not valid(Path(root) / a["path"], a)]


def verify_mrt3(root: Path = DEFAULT_ROOT) -> list[str]:
    return [a["path"] for a in mrt3_assets() if not valid(Path(root) / a["path"], a)]


def download_asset(
    asset: Descriptor, root: Path, revision: str, repository: str = "google/magenta-realtime-2"
) -> None:
    path = Path(root) / asset["path"]
    if valid(path, asset):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".part")
    url = f"https://huggingface.co/{repository}/resolve/{revision}/{asset['path']}"
    print("get", asset["path"], flush=True)
    try:
        with urllib.request.urlopen(url, timeout=120) as response, partial.open("wb") as dest:
            for block in iter(lambda: response.read(1024 * 1024), b""):
                dest.write(block)
        if not valid(partial, asset):
            raise ValueError(f"Hash/size mismatch: {asset['path']}")
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)


def _download(root: Path, models: Descriptor, files: list[Descriptor]) -> None:
    def fetch(asset: Descriptor) -> None:
        download_asset(asset, root, models["revision"], models["repository"])

    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fetch, files))


def prepare(root: Path = DEFAULT_ROOT, model: str = "both") -> None:
    _download(root, manifest()["models"], assets(model))
    missing = verify(root, model)
    if missing:
        raise RuntimeError("MRT2 installation incomplete: " + ", ".join(missing))
    print(f"MRT2 {model} model assets verified (native helper still requires a build).")


def prepare_mrt3_assets(root: Path = DEFAULT_ROOT) -> None:
    # MusicCoCa entries have the same paths and hashes. Never overwrite MRT2's
    # different, non-streaming SpectroStream encoder with the MRT3 export.
    _download(root, mrt3_manifest()["models"], mrt3_assets())
    missing = verify_mrt3(root)
    if missing:
        raise RuntimeError("MRT3 installation incomplete: " + ", ".join(missing))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--model", choices=("base", "small", "both", "mrt3"), default="both")
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--download", action="store_true")
    action.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    if args.download:
        if args.model == "mrt3":
            prepare_mrt3_assets(args.root)
        else:
            prepare(args.root, args.model)
        return 0
    missing = verify_mrt3(args.root) if args.model == "mrt3" else verify(args.root, args.model)
    print(json.dumps({"assets_verified": not missing, "missing_or_corrupt": missing}, indent=2))
    return int(bool(missing))


if __name__ == "__main__":
    raise SystemExit(main())
