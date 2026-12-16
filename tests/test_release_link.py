"""Verify published Mac release eligibility and MRT3 compatibility without network access."""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location(
    "release_link", Path(__file__).resolve().parents[1] / "packaging/macos/release_link.py"
)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def fixture(version: str) -> tuple[dict[str, Any], dict[str, Any], str]:
    name = f"Dance2Music-{version}-arm64.dmg"
    digest = "a" * 64
    url = (
        "https://github.com/Music-Intelligence-Lab/dance2music/releases/download/"
        f"mac-v{version}/{name}"
    )
    asset = {
        "name": name,
        "state": "uploaded",
        "size": 1234,
        "browser_download_url": url,
        "digest": "sha256:" + digest,
    }
    release = {
        "tag_name": f"mac-v{version}",
        "published_at": "2026-10-19",
        "draft": False,
        "prerelease": False,
        "assets": [asset],
    }
    manifest = {
        "version": version,
        "file": name,
        "sha256": digest,
        "bytes": 1234,
        "notarized": True,
        "architecture": "arm64",
        "minimum_macos": "14.0",
    }
    return release, manifest, f"{digest}  {name}\n"


class ReleaseTests(unittest.TestCase):
    def test_only_completed_matching_release_is_linked(self) -> None:
        release, manifest, checksums = fixture("1.2.3")
        asset = release["assets"][0]
        result = MODULE.release_info(release, manifest, checksums)
        self.assertEqual(result["url"], asset["browser_download_url"])
        update: dict[str, Any]
        for update in (
            {"draft": True},
            {"prerelease": True},
            {"published_at": None},
            {"tag_name": "mac-v1.2.4"},
            {"assets": []},
        ):
            self.assertIsNone(MODULE.release_info({**release, **update}, manifest, checksums))
        for update in (
            {"notarized": False},
            {"sha256": "b" * 64},
            {"bytes": 2**31},
            {"version": "../other"},
            {"version": None},
            {"architecture": "x86_64"},
            {"minimum_macos": "15.0"},
        ):
            self.assertIsNone(MODULE.release_info(release, {**manifest, **update}, checksums))
        self.assertIsNone(MODULE.release_info(release, manifest, "wrong checksum"))
        for update in (
            {"digest": "sha256:" + "b" * 64},
            {"browser_download_url": "https://example.com/test.dmg"},
            {"state": "open"},
        ):
            invalid = {**release, "assets": [{**asset, **update}]}
            self.assertIsNone(MODULE.release_info(invalid, manifest, checksums))

    def test_mrt3_handoff_starts_at_0_2_0(self) -> None:
        for version in ("0.1.0", "0.1.9", "0.1.100"):
            release, manifest, checksums = fixture(version)
            manifest["mrt3Handoff"] = True
            result = MODULE.release_info(release, manifest, checksums)
            self.assertFalse(result["mrt3Handoff"], version)
            self.assertEqual(result["version"], version)  # Still available for MRT2.
        for version in ("0.2.0", "0.2.1", "0.10.0", "1.0.0"):
            result = MODULE.release_info(*fixture(version))
            self.assertTrue(result["mrt3Handoff"], version)
        for version in ("0.2", "0.2.0-rc.1", "0.2.0+local", "0.2.0/other", "0.02.0"):
            self.assertIsNone(MODULE.release_info(*fixture(version)), version)

    def test_pages_prefers_compatible_download_when_an_older_app_is_reissued(self) -> None:
        responses: dict[str, bytes] = {}
        releases = []
        for version in ("0.1.1", "0.2.0"):
            release, manifest, checksums = fixture(version)
            releases.append(release)
            for name, data in (
                ("release-manifest.json", json.dumps(manifest)),
                ("SHA256SUMS", checksums),
            ):
                url = f"https://example.test/{version}/{name}"
                release["assets"].append({"name": name, "browser_download_url": url})
                responses[url] = data.encode()
        index = f"https://api.github.com/repos/{MODULE.REPOSITORY}/releases?per_page=100"
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "app-release.json"
            with (
                patch.object(MODULE, "read", side_effect=responses.__getitem__),
                patch("sys.argv", ["release_link.py", str(output)]),
            ):
                responses[index] = json.dumps(releases[:1]).encode()
                MODULE.main()
                legacy = json.loads(output.read_text())
                self.assertEqual(legacy["schema"], 1)
                self.assertFalse(legacy["release"]["mrt3Handoff"])
                responses[index] = json.dumps(releases).encode()
                MODULE.main()
                published = json.loads(output.read_text())
                self.assertEqual(published["release"]["version"], "0.2.0")
                self.assertTrue(published["release"]["mrt3Handoff"])


if __name__ == "__main__":
    unittest.main()
