"""Real backend process lifecycle with tiny offline fixture assets."""

import errno
import hashlib
import http.client
import json
import os
import selectors
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]


class BackendTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.resources = self.root / "Moved App.app/Contents/Resources"
        self.state = self.root / "state"
        self.resources.mkdir(parents=True)
        self.state.mkdir()
        record = []
        for relative in (
            "Helpers/mrt2/mrt2_helper",
            "Helpers/mrt2/mlx.metallib",
            "Helpers/mrt3/mrt3_helper",
            "Helpers/mrt3/mlx.metallib",
            "Helpers/backend/dance2music-backend",
        ):
            path = self.resources.parent / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"fixture")
            record.append(
                {"path": relative, "bytes": 7, "sha256": hashlib.sha256(b"fixture").hexdigest()}
            )
        (self.resources / "binaries.json").write_text(json.dumps({"schema": 1, "files": record}))
        for version, directory in ((2, "magenta"), (3, "mrt3")):
            native = self.resources / "native" / directory
            native.mkdir(parents=True)
            assets = []
            for name in (f"models/mrt{version}", "resources/musiccoca/shared"):
                target = self.state / "magenta" / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(b"model")
                assets.append(
                    {"path": name, "bytes": 5, "sha256": hashlib.sha256(b"model").hexdigest()}
                )
            models = {
                "repository": f"google/magenta-realtime-{version}",
                "revision": f"fixture-{version}",
                "assets": assets,
            }
            (native / "manifest.lock.json").write_text(json.dumps({"models": models}))
        web = self.resources / "web/live"
        web.mkdir(parents=True)
        (web / "index.html").write_text("offline fixture")
        for name in ("mediapipe", "scene", "piano"):
            (web / f"{name}-assets.lock.json").write_text('{"files": []}')

    def start(self, *extra: str, parent: int | None = None) -> subprocess.Popen[str]:
        process = subprocess.Popen(
            [
                sys.executable,
                str(ROOT / "packaged_backend.py"),
                "--resources",
                str(self.resources),
                "--state",
                str(self.state),
                "--logs",
                str(self.root / "logs"),
                "--parent-pid",
                str(parent or os.getpid()),
                *extra,
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        def cleanup() -> None:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
            assert process.stdout and process.stderr
            process.stdout.close()
            process.stderr.close()

        self.addCleanup(cleanup)
        return process

    def until(self, process: subprocess.Popen[str], wanted: str) -> dict[str, Any]:
        # Unbuffered OS reads avoid TextIOWrapper buffering hiding ready lines.
        selector = selectors.DefaultSelector()
        assert process.stdout and process.stderr
        selector.register(process.stdout, selectors.EVENT_READ)
        buffer = b""
        deadline = time.monotonic() + 20
        try:
            while time.monotonic() < deadline:
                if not selector.select(timeout=0.2):
                    continue
                data = os.read(process.stdout.fileno(), 65536)
                if not data:
                    self.fail("Backend exited before event: " + process.stderr.read())
                buffer += data
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    event = json.loads(line)
                    if event["event"] == wanted:
                        return event
                    if event["event"] == "error":
                        self.fail(str(event))
            self.fail("Backend status timeout")
        finally:
            selector.close()

    def test_ready_singleton_shutdown_relaunch_and_port_conflict(self) -> None:
        with socket.socket() as probe:
            try:
                probe.bind(("127.0.0.1", 5092))
            except OSError as error:
                if error.errno != errno.EADDRINUSE:
                    raise
                self.skipTest("Port 5092 belongs to an existing service")
        process = self.start()
        self.assertEqual(self.until(process, "ready")["url"], "http://127.0.0.1:5092/live/")
        connection = http.client.HTTPConnection("127.0.0.1", 5092)
        connection.request("GET", "/live/")
        self.assertEqual(connection.getresponse().read(), b"offline fixture")

        def status(version: int) -> dict[str, Any]:
            path = "/magenta/status" if version == 2 else "/magenta/mrt3/status"
            connection.request("GET", path, headers={"X-D2M-Local": "1"})
            return json.loads(connection.getresponse().read())

        for version in (2, 3):
            response = status(version)
            self.assertTrue(response["ready"])
            self.assertEqual(response["provenance"]["models"]["revision"], f"fixture-{version}")
        model = self.state / "magenta/models/mrt3"
        model.write_bytes(b"wrong")
        self.assertFalse(status(3)["ready"])
        self.assertTrue(status(2)["ready"])
        model.write_bytes(b"model")
        shared = self.state / "magenta/resources/musiccoca/shared"
        shared.write_bytes(b"wrong")
        self.assertFalse(status(2)["ready"])
        self.assertFalse(status(3)["ready"])
        shared.write_bytes(b"model")
        connection.close()
        second = self.start()
        self.assertEqual(self.until(second, "error")["code"], "already_running")
        self.assertEqual(second.wait(timeout=5), 1)
        process.terminate()
        self.assertEqual(process.wait(timeout=5), 0)
        again = self.start()
        self.until(again, "ready")
        again.terminate()
        again.wait(timeout=5)
        with socket.socket() as other:
            other.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            other.bind(("127.0.0.1", 5092))
            other.listen()
            conflict = self.start()
            self.assertEqual(self.until(conflict, "error")["code"], "port_in_use")
            self.assertEqual(conflict.wait(timeout=5), 1)
            self.assertEqual(other.getsockname()[1], 5092)

    def test_launcher_parent_mismatch_exits(self) -> None:
        # An impossible launcher parent simulates a launcher that has exited.
        process = self.start(parent=2147483647)
        self.assertEqual(process.wait(timeout=5), 0)
        self.assertFalse((self.state / "launcher.lock").exists())
        assert process.stdout
        self.assertEqual(process.stdout.read(), "")


if __name__ == "__main__":
    unittest.main()
