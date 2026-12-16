"""Hardware acceptance for the pinned helper. Run with prepared offline assets.

python tests/test_mrt3_native.py --seconds 600 --pose
python tests/test_mrt3_native.py --seconds 600 --pose --with-mrt2

The optional pose load uses local MediaPipe Full GPU in Playwright/Chrome on a
synthetic moving figure. This benchmarks inference independently of Live's UI.
"""

import argparse
import json
import math
import select
import statistics
import struct
import subprocess
import time
from array import array
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "output/mrt3-native"
HEADER = struct.Struct("<4sIIIdII")
PROMPT = "tight, tasteful rhythm section"
SAMPLES = 1920


class Helper:
    """Communicate with the actual child over the same binary channel used by Live."""

    def __init__(self, binary: Path, assets: Path) -> None:
        self.name = binary.name
        with (OUTPUT / f"{binary.name}.log").open("wb") as log:
            self.process = subprocess.Popen(
                [str(binary), str(assets), "base", "1", "1"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                bufsize=0,
            )
        self.frames = 0
        self.underruns = 0
        self.frame_ms: list[float] = []
        self.edits: list[dict[str, Any]] = []

    def write(self, message: bytes) -> None:
        assert self.process.stdin
        data = memoryview(struct.pack("<I", len(message)) + message)
        while data:
            written = self.process.stdin.write(data)
            if not written:
                raise EOFError("Helper stopped reading")
            data = data[written:]

    def command(self, kind: str, **values: object) -> None:
        fields = dict(session=1, generation=1, type=kind, **values)
        self.write(b"J" + json.dumps(fields).encode())

    def read(self, length: int) -> bytes:
        assert self.process.stdout
        data = bytearray()
        while len(data) < length:
            if not select.select([self.process.stdout], [], [], 90)[0]:
                raise TimeoutError("No response from native helper")
            chunk = self.process.stdout.read(length - len(data))
            if not chunk:
                raise EOFError(f"Helper exited. Check {OUTPUT} for stderr")
            data.extend(chunk)
        return bytes(data)

    def receive(self, kind: str) -> bytes:
        while True:
            (length,) = struct.unpack("<I", self.read(4))
            assert 1 < length <= 1024 * 1024
            packet = self.read(length)
            if packet[:1] == b"P":
                self.frames += 1
                assert kind == "audio"
                return packet[1:]
            assert packet[:1] == b"J"
            message = json.loads(packet[1:])
            assert message["session"] == message["generation"] == 1
            tag = message["type"]
            assert tag != "error", message
            if tag == "metrics":
                self.frame_ms.append(message["frame_ms"])
            if tag == "steer":
                self.edits.append(message)
            if tag == "underrun":
                self.underruns += 1
            if tag == kind and message["state"] == "ready":
                if kind == "status" and self.name == "mrt3_helper":
                    assert message["lookahead_ms"] == 240
                return packet[1:]

    def drain(self) -> None:
        assert self.process.stdout
        while select.select([self.process.stdout], [], [], 0)[0]:
            assert self.receive("audio").startswith(b"D2M2")

    def close(self) -> None:
        try:
            if self.process.poll() is None:
                if self.name == "mrt2_helper":
                    self.drain()
                self.command("stop")
                assert self.process.wait(timeout=3) == 0
        finally:
            if self.process.poll() is None:
                self.process.kill()
                self.process.wait(timeout=5)
            assert self.process.stdin and self.process.stdout
            self.process.stdin.close()
            self.process.stdout.close()


def pulse_train(hz: int) -> list[bytes]:
    """One second of stereo, −14 dB peak 120 BPM pitched pulses at 48 kHz."""
    signal = array("f")
    for sample in range(48000):
        t = sample / 48000
        value = 0.2 * math.exp(-6 * (t % 0.5)) * math.sin(math.tau * hz * t)
        signal.extend((value, value))
    return [signal[i : i + SAMPLES * 2].tobytes() for i in range(0, len(signal), SAMPLES * 2)]


def step(helper: Helper, seq: int, pcm: bytes) -> bytes:
    header = HEADER.pack(b"D2M3", 1, 1, seq, seq * 40.0, 48000, SAMPLES)
    helper.write(b"P" + header + pcm)
    packet = helper.receive("audio")
    assert packet[: HEADER.size] == header and len(packet) == HEADER.size + len(pcm)
    block = packet[HEADER.size :]
    assert all(map(math.isfinite, memoryview(block).cast("f")))
    return block


def responsiveness(helper: Helper) -> None:
    """Same initial state must repeat. Each independent conditioning change must matter."""
    results = []
    for revision, (hz, role, style) in enumerate(
        (
            (220, "bass+drums", PROMPT),
            (220, "bass+drums", PROMPT),
            (330, "bass+drums", PROMPT),
            (220, "other", PROMPT),
            (220, "bass+drums", "bright jazz piano"),
        )
    ):
        helper.command("reset-input")
        helper.command("steer", revision=revision, role=role, style=style)
        helper.receive("steer")
        assert helper.edits[-1]["revision"] == revision
        blocks = [step(helper, i, frame) for i, frame in enumerate(pulse_train(hz))]
        assert not any(blocks[0]), "First streaming encoder step must be silent"
        samples = memoryview(b"".join(blocks)).cast("f")
        assert max(map(abs, samples)) > 1e-4
        results.append(blocks)
    assert results[0] == results[1], "Reset did not restore deterministic decoder state"
    assert all(other != results[0] for other in results[2:]), "Conditioning had no effect"
    helper.command("reset-input")


@contextmanager
def pose_load() -> Iterator[Any]:
    from playwright.sync_api import Route, sync_playwright

    assets = ROOT / "web/live/vendor/mediapipe"
    origin = "http://127.0.0.1/"

    def route_handler(route: Route) -> None:
        path = route.request.url.removeprefix(origin)
        asset = (assets / path).resolve()
        if not path:
            route.fulfill(body="<!doctype html><title>Pose</title>", content_type="text/html")
        elif asset.is_relative_to(assets) and asset.is_file():
            route.fulfill(path=asset)
        else:
            route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page()
        page.route("**/*", route_handler)
        page.goto(origin)
        page.evaluate(
            """async () => {
              const {FilesetResolver,PoseLandmarker} = await import('/vision_bundle.mjs');
              const files = await FilesetResolver.forVisionTasks('/wasm');
              const pose = await PoseLandmarker.createFromOptions(files, {
                baseOptions: { modelAssetPath: '/pose_landmarker_full.task', delegate: 'GPU' },
                runningMode:'VIDEO'
              });
              const canvas = document.createElement('canvas');
              canvas.width=640; canvas.height=480;
              const ctx = canvas.getContext('2d');
              let frames = 0, detected = 0, start = performance.now();
              function step() {
                ctx.fillStyle='#ccc'; ctx.fillRect(0,0,640,480);
                ctx.lineCap='round';
                function line(x,y,u,v,color,width) {
                  ctx.strokeStyle=color; ctx.lineWidth=width;
                  ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(u,v); ctx.stroke();
                }
                line(320,80,320,91,'#382720',54);
                line(320,80,320,98,'#ebb186',48);
                line(320,110,320,148,'#ebb186',28);
                for(let side of [-1,1]) {
                  line(320+side*19,227,320+side*31,411,'#253961',33);
                  line(320+side*31,420,320+side*52,420,'#142139',25);
                  line(320+side*40,152,320+side*138,100+27*Math.sin(frames*.08),'#ebb186',22);
                  line(320+side*35,150,320+side*72,134,'#2b5c9d',32);
                }
                line(320,161,320,215,'#2b5c9d',89);
                const result = pose.detectForVideo(canvas, performance.now());
                ++frames; detected += result.landmarks.length;
                requestAnimationFrame(step);
              }
              window.measure = () => {
                const result = {fps:frames*1000/(performance.now()-start),frames,detected};
                frames = detected = 0;
                start = performance.now();
                return result;
              };
              step();
            }"""
        )
        try:
            yield page
        finally:
            browser.close()


def benchmark(seconds: int, root: Path, pose: bool, concurrent: bool) -> None:
    pcm = pulse_train(220) + pulse_train(330)
    result: dict[str, Any] = {"seconds": seconds, "with_mrt2_base": concurrent}
    with ExitStack() as stack:
        page = stack.enter_context(pose_load()) if pose else None
        if page:
            page.wait_for_timeout(1000)
            page.evaluate("measure()")
            page.wait_for_timeout(10000)
            result["baseline"] = page.evaluate("measure()")
        helper = Helper(root / "build-mrt3/mrt3_helper", root)
        stack.callback(helper.close)
        helper.receive("status")
        responsiveness(helper)
        helper.command("steer", revision=5, role="bass+drums", style=PROMPT)
        helper.receive("steer")
        helper.frame_ms.clear()
        other = None
        if concurrent:
            assets = Path(json.loads((root / "installation.json").read_text())["asset_root"])
            other = Helper(root / "build-native/mrt2_helper", assets)
            stack.callback(other.close)
            for index, text in enumerate(("organ", "funk", "piano")):
                other.command("prompt", index=index, text=text, revision=1)
            other.receive("status")
        if page:
            page.evaluate("measure()")
        print("Native steady-state run started", result, flush=True)
        elapsed = []
        start = time.monotonic()
        for i in range(seconds * 25):
            target = start + i * 0.04
            time.sleep(max(0.0, target - time.monotonic()))
            if i == seconds * 25 // 2:
                helper.command("steer", revision=6, role="auto", style="bright jazz piano")
            if other:
                other.drain()
                if i % 25 == 0:
                    other.command("note", note=60, on=i % 50 == 0)
            step(helper, i + 1, pcm[i % len(pcm)])
            elapsed.append((time.monotonic() - target) * 1000)
        duration = time.monotonic() - start
        if page:
            result["pose"] = page.evaluate("measure()")
            result["pose_ratio"] = result["pose"]["fps"] / result["baseline"]["fps"]
        if other:
            result.update(mrt2_blocks=other.frames, mrt2_underruns=other.underruns)
            assert other.frames >= seconds * 49
        result.update(
            frames=len(elapsed),
            fps=len(elapsed) / duration,
            frame_ms=statistics.mean(helper.frame_ms),
            latency_p95_ms=statistics.quantiles(elapsed, n=20)[18],
            late_frames=sum(ms > 200 for ms in elapsed),
            edits=helper.edits,
        )
    report = OUTPUT / ("with-mrt2.json" if concurrent else "solo.json")
    report.write_text(json.dumps(result, indent=2) + "\n")
    print(report.read_text(), flush=True)
    assert helper.edits[-1]["revision"] == 6
    assert duration <= seconds + 0.04 and result["frame_ms"] < 40
    assert result["latency_p95_ms"] < 200
    if pose:
        assert result["pose_ratio"] >= 0.85
        for key in ("baseline", "pose"):
            assert result[key]["detected"] >= result[key]["frames"] * 0.95


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT / ".magenta")
    parser.add_argument("--seconds", type=int, default=20)
    parser.add_argument("--pose", action="store_true")
    parser.add_argument("--with-mrt2", action="store_true")
    args = parser.parse_args()
    if args.seconds < 2:
        parser.error("At least two seconds are required")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    benchmark(args.seconds, args.root, args.pose, args.with_mrt2)


if __name__ == "__main__":
    main()
