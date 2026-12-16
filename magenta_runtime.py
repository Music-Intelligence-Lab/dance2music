"""Local-only WebSocket/stdio bridge for the process-isolated native Magenta hosts.

There is no download or alternate generator in the session path. A separate
helper process per session makes Cancel/Stop reclaim all native/GPU resources,
including upstream background encoding jobs.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import queue
import secrets
import struct
import subprocess
import threading
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import IO, Any, cast
from urllib.parse import parse_qs, urlsplit

from magenta_assets import DEFAULT_ROOT, LOCK, MRT3_LOCK, sha256, verify, verify_mrt3

Installation = tuple[Path, Path, dict[str, Any]]

MAX_MESSAGE = 1024 * 1024


def read_exact(stream: IO[bytes], size: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < size:
        chunk = stream.read(size - len(chunks))
        if not chunk:
            raise EOFError("Local connection closed")
        chunks.extend(chunk)
    return bytes(chunks)


def write_exact(stream: IO[bytes], data: bytes) -> None:
    remaining = memoryview(data)
    while remaining:
        written = stream.write(remaining)
        if not written:
            raise EOFError("Helper pipe closed")
        remaining = remaining[written:]


def read_websocket(stream: IO[bytes]) -> tuple[int, bytes]:
    first, second = read_exact(stream, 2)
    opcode = first & 15
    if first & 0x70 or not first & 0x80 or not second & 0x80 or opcode not in (1, 2, 8, 9, 10):
        raise ValueError("Unsupported WebSocket frame")
    length = second & 127
    if length == 126:
        (length,) = struct.unpack("!H", read_exact(stream, 2))
    elif length == 127:
        (length,) = struct.unpack("!Q", read_exact(stream, 8))
    if length > MAX_MESSAGE or (opcode >= 8 and length > 125):
        raise ValueError("WebSocket frame too large")
    mask = read_exact(stream, 4)
    payload = read_exact(stream, length)
    return opcode, bytes(v ^ mask[i % 4] for i, v in enumerate(payload))


def websocket_frame(opcode: int, payload: bytes) -> bytes:
    length = len(payload)
    header = (
        bytes((0x80 | opcode, length))
        if length < 126
        else (
            bytes((0x80 | opcode, 126)) + struct.pack("!H", length)
            if length < 65536
            else bytes((0x80 | opcode, 127)) + struct.pack("!Q", length)
        )
    )
    return header + payload


def upgrade_websocket(handler: BaseHTTPRequestHandler, key: str) -> None:
    accept = base64.b64encode(
        hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()
    ).decode()
    handler.send_response(101)
    handler.send_header("Upgrade", "websocket")
    handler.send_header("Connection", "Upgrade")
    handler.send_header("Sec-WebSocket-Accept", accept)
    handler.end_headers()
    handler.close_connection = True
    handler.connection.settimeout(5)


class MagentaRuntime:
    name = "MRT2"
    endpoint = "/magenta"
    models: tuple[str, ...] = ("base", "small")
    magic = b"D2M2"
    receipt = "installation.json"
    manifest_path = LOCK
    binary = "build-native/mrt2_helper"
    sources: tuple[str, ...] = ("helper.cpp", "CMakeLists.txt", "embedding.patch")
    log_name = "latest.log"

    def __init__(
        self,
        root: Path = DEFAULT_ROOT,
        *,
        installation_check: Callable[[], Installation] | None = None,
        log_root: Path | None = None,
    ) -> None:
        self.root = Path(root)
        self.installation_check = installation_check
        self.log_root = Path(log_root) if log_root is not None else self.root / "logs"
        self.token = secrets.token_urlsafe(32)
        self.lock = threading.Lock()
        self.process_lock = threading.Lock()
        self.closing = False
        self.process: subprocess.Popen[bytes] | None = None

    def verify_models(self, assets: Path) -> list[str]:
        return verify(assets)

    def installation(self) -> Installation:
        if self.installation_check is not None:
            return self.installation_check()
        receipt = self.root / self.receipt
        if not receipt.is_file():
            raise RuntimeError(
                f"{self.name} is not installed. Run python live.py --offline with internet."
            )
        installed = json.loads(receipt.read_text())
        if installed.get("manifest_sha256") != sha256(self.manifest_path):
            raise RuntimeError(f"{self.name} version mismatch. Prepare offline assets again.")
        for name in self.sources:
            if installed.get("native_sources", {}).get(name) != sha256(
                self.manifest_path.parent / name
            ):
                raise RuntimeError(f"{self.name} source changed. Prepare offline assets again.")
        binary = self.root / self.binary
        if not binary.is_file() or sha256(binary) != installed.get("helper_sha256"):
            raise RuntimeError(
                f"{self.name} helper is missing or corrupt; prepare offline assets again."
            )
        metallib = binary.with_name("mlx.metallib")
        if not metallib.is_file() or sha256(metallib) != installed.get("metallib_sha256"):
            raise RuntimeError(
                f"{self.name} Metal shader library missing or corrupt. Run offline setup."
            )
        assets = Path(installed["asset_root"])
        missing = self.verify_models(assets)
        if missing:
            raise RuntimeError(f"{self.name} assets missing or corrupt: " + ", ".join(missing))
        return binary, assets, installed

    def stop(self, shutdown: bool = False) -> None:
        with self.process_lock:
            self.closing |= shutdown
            process = self.process
            if process and process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)

    def check_pcm(self, payload: bytes, session: int, generation: int) -> bool:
        """Ignore obsolete streams and reject malformed audio before native inference."""
        if len(payload) < 32 or payload[:4] != self.magic:
            return False
        if struct.unpack_from("<II", payload, 4) != (session, generation):
            return False
        timestamp, rate, frames = struct.unpack_from("<dII", payload, 16)
        if (
            not math.isfinite(timestamp)
            or rate != 48000
            or frames > 4800
            or len(payload) != 32 + frames * 8
        ):
            raise ValueError("Invalid PCM dimensions or clock")
        return True

    def status(self) -> dict[str, Any]:
        try:
            _, _, installed = self.installation()
            return {"ready": True, "token": self.token, "provenance": installed}
        except (OSError, ValueError, RuntimeError, KeyError) as error:
            return {"ready": False, "message": str(error)}

    def reject_busy(self, handler: BaseHTTPRequestHandler, key: str) -> None:
        handler.send_error(409, f"Another {self.name} session is running")

    def handle(self, handler: BaseHTTPRequestHandler) -> bool:
        path = urlsplit(handler.path)
        if path.path not in (self.endpoint + "/status", self.endpoint + "/ws"):
            return False
        authority = handler.headers.get("Host", "")
        port = cast(HTTPServer, handler.server).server_port
        allowed = {
            f"127.0.0.1:{port}",
            f"localhost:{port}",
        }
        origin = handler.headers.get("Origin")
        if authority not in allowed or (origin and origin != "http://" + authority):
            handler.send_error(403, "Application origin required")
            return True
        if path.path == self.endpoint + "/status":
            if handler.headers.get("X-D2M-Local") != "1":
                handler.send_error(403, "Same-origin application request required")
                return True
            payload = json.dumps(self.status()).encode()
            handler.send_response(200)
            handler.send_header("Content-Type", "application/json")
            handler.send_header("Cache-Control", "no-store")
            handler.send_header("Content-Length", str(len(payload)))
            handler.end_headers()
            handler.wfile.write(payload)
            return True
        query = parse_qs(path.query)
        token = query.get("token", [""])[0]
        if (
            origin != "http://" + authority
            or not token.isascii()
            or not hmac.compare_digest(token, self.token)
        ):
            handler.send_error(403, "Application session token required")
            return True
        try:
            key = handler.headers["Sec-WebSocket-Key"]
            if (
                handler.headers.get("Upgrade", "").lower() != "websocket"
                or "upgrade"
                not in [v.strip() for v in handler.headers.get("Connection", "").lower().split(",")]
                or handler.headers.get("Sec-WebSocket-Version") != "13"
                or len(base64.b64decode(key, validate=True)) != 16
            ):
                raise ValueError("Invalid WebSocket handshake")
            session = int(query["session"][0])
            generation = int(query["generation"][0])
            model = query["model"][0]
            if not (0 < session < 2**32 and 0 < generation < 2**32) or model not in self.models:
                raise ValueError("Invalid model/session")
            # Validate before claiming the slot. MRT2 reconnects immediately on
            # fallback while its previous helper may still be shutting down.
            binary, assets, _ = self.installation()
        except (ValueError, KeyError, TypeError, RuntimeError, OSError) as error:
            handler.send_error(400, str(error))
            return True
        if not self.lock.acquire(blocking=False):
            self.reject_busy(handler, key)
            return True
        process = None
        threads = []
        closed = threading.Event()
        output_done = threading.Event()
        outgoing: queue.Queue[tuple[int, bytes]] = queue.Queue(maxsize=25)
        # Credit spans TCP, the browser's event queue, and its Worklet port.
        # A stalled browser can retain at most five unacknowledged PCM blocks.
        in_flight: set[int] = set()
        credit_lock = threading.Lock()
        try:
            upgrade_websocket(handler, key)
            logdir = self.log_root
            logdir.mkdir(parents=True, exist_ok=True)
            with self.process_lock, (logdir / self.log_name).open("wb") as log:
                if self.closing:
                    raise RuntimeError("Local service is shutting down")
                process = subprocess.Popen(
                    [str(binary), str(assets), model, str(session), str(generation)],
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=log,
                    bufsize=0,
                )
                self.process = process

            assert process.stdout is not None and process.stdin is not None
            source, sink = process.stdout, process.stdin
            # Keep the socket reader responsive to Close even when a native
            # worker stops draining stdin. The owner can then terminate it.
            incoming: queue.Queue[bytes] = queue.Queue(maxsize=16)

            def feed() -> None:
                try:
                    while not closed.is_set():
                        try:
                            packet = incoming.get(timeout=0.1)
                        except queue.Empty:
                            continue
                        write_exact(sink, packet)
                except (OSError, EOFError):
                    closed.set()

            def output() -> None:
                try:
                    while not closed.is_set():
                        (size,) = struct.unpack("<I", read_exact(source, 4))
                        if not 1 < size <= MAX_MESSAGE:
                            raise ValueError("Invalid helper packet")
                        payload = read_exact(source, size)
                        if payload[:1] not in (b"J", b"P"):
                            raise ValueError("Invalid helper packet type")
                        if payload[:1] == b"P":
                            if not self.check_pcm(payload[1:], session, generation):
                                continue
                            (sequence,) = struct.unpack_from("<I", payload, 13)
                            with credit_lock:
                                if len(in_flight) >= 5:
                                    continue  # consume/drop old native output, preserving live time
                                in_flight.add(sequence)
                        try:
                            outgoing.put_nowait((1 if payload[:1] == b"J" else 2, payload[1:]))
                        except queue.Full as error:
                            # Close a blocked peer; never accumulate output latency.
                            raise RuntimeError("Playback transport stalled") from error
                except EOFError:
                    pass  # Drain the final native status/error before closing.
                except (OSError, RuntimeError, ValueError):
                    closed.set()
                finally:
                    output_done.set()

            def sender() -> None:
                try:
                    while not closed.is_set():
                        try:
                            opcode, payload = outgoing.get(timeout=0.1)
                        except queue.Empty:
                            if output_done.is_set():
                                break
                            continue
                        handler.connection.sendall(websocket_frame(opcode, payload))
                except OSError:
                    closed.set()
                finally:
                    closed.set()
                    try:
                        handler.connection.shutdown(2)
                    except OSError:
                        pass

            threads = [threading.Thread(target=fn, daemon=True) for fn in (output, sender, feed)]
            for thread in threads:
                thread.start()
            while not closed.is_set():
                opcode, payload = read_websocket(cast(IO[bytes], handler.rfile))
                if opcode == 8:
                    break
                if opcode == 9:
                    outgoing.put_nowait((10, payload))
                    continue
                if opcode == 10:
                    continue
                if opcode == 1:
                    value = json.loads(payload)
                    if (
                        not isinstance(value, dict)
                        or value.get("session") != session
                        or value.get("generation") != generation
                    ):
                        continue
                    if value.get("type") == "ping":
                        continue
                    if value.get("type") == "output-ack":
                        sequence = value.get("sequence")
                        if isinstance(sequence, int):
                            with credit_lock:
                                in_flight.discard(sequence)
                        continue
                    message = b"J" + payload
                else:
                    if not self.check_pcm(payload, session, generation):
                        continue
                    message = b"P" + payload
                incoming.put_nowait(struct.pack("<I", len(message)) + message)
        except (OSError, EOFError, ValueError, RuntimeError, queue.Full):
            pass
        finally:
            closed.set()
            if process is not None:
                self.stop()
                for thread in threads:
                    thread.join(timeout=1)
                if process.stdin:
                    process.stdin.close()
                if process.stdout:
                    process.stdout.close()
            self.process = None
            self.lock.release()
        return True


class Mrt3Runtime(MagentaRuntime):
    """An independent session slot, process and shader library for audio-to-audio."""

    name = "MRT3"
    endpoint = "/magenta/mrt3"
    models = ("base",)
    magic = b"D2M3"
    receipt = "installation-mrt3.json"
    manifest_path = MRT3_LOCK
    binary = "build-mrt3/mrt3_helper"
    sources = ("helper.cpp", "CMakeLists.txt")
    log_name = "mrt3-latest.log"

    def status(self) -> dict[str, Any]:
        if self.lock.locked():
            return {"ready": False, "busy": True, "message": "Another tab is using MRT3."}
        return super().status()

    def reject_busy(self, handler: BaseHTTPRequestHandler, key: str) -> None:
        # Two tabs can both see ready. Browsers hide HTTP upgrade errors, so
        # send the losing tab a WebSocket "Try Again Later" close instead.
        upgrade_websocket(handler, key)
        handler.connection.sendall(websocket_frame(8, struct.pack("!H", 1013) + b"busy"))

    def verify_models(self, assets: Path) -> list[str]:
        return verify_mrt3(assets)

    def check_pcm(self, payload: bytes, session: int, generation: int) -> bool:
        if not super().check_pcm(payload, session, generation):
            return False
        if len(payload) != 32 + 1920 * 8:
            raise ValueError("MRT3 requires exactly 40 ms of stereo audio")
        return True
