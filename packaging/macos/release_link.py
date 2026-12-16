"""Pages build: expose a download only for a completed, published Mac release."""

import argparse
import json
import os
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

REPOSITORY = "Music-Intelligence-Lab/dance2music"
VERSION = re.compile(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}")
FIRST_MRT3_HANDOFF = (0, 2, 0)


def read(url: str) -> bytes:
    headers = (
        {"Accept": "application/vnd.github+json"}
        if url.startswith("https://api.github.com/")
        else {}
    )
    if headers and os.environ.get("GH_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
    request = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def release_info(
    release: dict[str, Any], manifest: dict[str, Any], checksums: str
) -> dict[str, Any] | None:
    """Retain older verified downloads for MRT2 without offering them for MRT3."""
    if release.get("draft") or release.get("prerelease") or not release.get("published_at"):
        return None
    version = manifest.get("version")
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        return None
    filename = f"Dance2Music-{version}-arm64.dmg"
    if (
        release.get("tag_name") != "mac-v" + version
        or manifest.get("notarized") is not True
        or manifest.get("file") != filename
        or manifest.get("architecture") != "arm64"
        or manifest.get("minimum_macos") != "14.0"
    ):
        return None
    asset = next(
        (a for a in release["assets"] if a["name"] == filename and a["state"] == "uploaded"), None
    )
    digest = manifest.get("sha256")
    size = manifest.get("bytes")
    if (
        not asset
        or not isinstance(digest, str)
        or not re.fullmatch(r"[a-f0-9]{64}", digest)
        or type(size) is not int
        or not 0 < size < 2 * 1024**3
        or asset["size"] != size
        or asset.get("digest") != "sha256:" + digest
        or f"{digest}  {filename}" not in checksums.splitlines()
    ):
        return None
    url = f"https://github.com/{REPOSITORY}/releases/download/mac-v{version}/{filename}"
    if asset["browser_download_url"] != url:
        return None
    return {
        "version": version,
        "url": url,
        "sha256": digest,
        "bytes": size,
        "mrt3Handoff": tuple(map(int, version.split("."))) >= FIRST_MRT3_HANDOFF,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    result = None
    try:
        releases = json.loads(
            read(f"https://api.github.com/repos/{REPOSITORY}/releases?per_page=100")
        )
        for release in releases:
            if (
                not release["tag_name"].startswith("mac-v")
                or release.get("draft")
                or release.get("prerelease")
            ):
                continue
            assets = {a["name"]: a for a in release["assets"]}
            if not {"release-manifest.json", "SHA256SUMS"}.issubset(assets):
                continue
            manifest = json.loads(read(assets["release-manifest.json"]["browser_download_url"]))
            checksums = read(assets["SHA256SUMS"]["browser_download_url"]).decode()
            candidate = release_info(release, manifest, checksums)
            if candidate and candidate["mrt3Handoff"]:
                result = candidate
                break
            # A maintenance release for an older app may have been published more recently.
            result = result or candidate
    except (urllib.error.URLError, ValueError, KeyError, TimeoutError) as error:
        print("No verified Mac release link:", error)
    args.destination.write_text(json.dumps({"schema": 1, "release": result}, indent=2) + "\n")


if __name__ == "__main__":
    main()
