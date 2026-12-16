"""Device-free MRT3 streaming reference. Run with Python 3.12 and prepared local weights."""

import argparse
import json
import time
from collections import deque
from collections.abc import Callable
from pathlib import Path
from typing import Literal

import numpy as np
from numpy.typing import NDArray

RATE = 48_000
SAMPLES = 1_920
FPS = RATE // SAMPLES
# Google HelloA2aProcessor measures this from the start of the newest input frame.
LEAD = 8 - 1 - 1  # token anticipation minus encoder and decoder lookahead
DEFAULT_STYLE = "tight, tasteful rhythm section"
Frame = NDArray[np.float32]
Source = Literal["live", "daw", "both"]
Generate = Callable[[Frame, str, str], Frame]


def load_generator(assets: Path) -> Generate:
    """Create one Google MLX stream, retaining model state across steering changes."""
    import mlx.core as mx
    from magenta_rt import MagentaRTA2AMlxfn, audio, paths

    paths.set_magenta_home(assets.resolve())
    mx.random.seed(42)
    model = MagentaRTA2AMlxfn(
        size="mrt3_base",
        temperature=1.0,
        top_k=30,
        cfg_scales={"musiccoca": 1.4, "audio": 0.6, "role": 3.6},
    )
    state = None
    style = None
    prompt = None

    def generate(frame: Frame, role: str, text: str) -> Frame:
        nonlocal state, style, prompt
        if text != prompt:
            style = model.tokenize_style(model.embed_style(text, use_mapper=True))
            prompt = text
        output, state = model.generate(
            audio.Waveform(frame, RATE),
            style=style,
            role=None if role == "auto" else role,
            state=state,
        )
        # Google's step encoder consumes one complete input before returning tokens.
        return output.samples if output.num_samples else np.zeros_like(frame)

    return generate


def check_frame(frame: Frame) -> None:
    """Every input and output is one finite 40 ms stereo block at 48 kHz."""
    if frame.shape != (SAMPLES, 2) or frame.dtype != np.float32 or not np.isfinite(frame).all():
        raise ValueError("Expected 1920 stereo samples, all finite float32")


class Stream:
    """Synchronous reference for frame selection, anticipation, mute and recording."""

    def __init__(self, generate: Generate) -> None:
        self.generate = generate
        self.pending: deque[Frame] = deque()
        self.quiet = 2 * FPS
        self.started = False
        self.gain = 0.0

    def process(
        self,
        live: Frame,
        daw: Frame | None = None,
        *,
        enabled: bool = False,
        source: Source | None = None,
        midi_only: bool = False,
        master: float = 1.0,
        level_db: float = -6.0,
        keep_playing: bool = False,
        role: str = "bass+drums",
        style: str = DEFAULT_STYLE,
    ) -> tuple[Frame, Frame, Frame]:
        """Return speaker, recording and isolated backing frames, in that order.

        Input frames contain (1920, 2) normalized 48 kHz samples. Live is post-fader
        and pre-master. None means disconnected DAW. No mic or backing input exists.
        """
        check_frame(live)
        if daw is not None:
            check_frame(daw)
        if source is None:
            source = "daw" if midi_only else "live"
        elif source not in ("live", "daw", "both"):
            raise ValueError("Expected a Live, DAW or combined source")
        backing = np.zeros_like(live)
        if not enabled or (source == "daw" and daw is None):
            self.pending.clear()
            self.gain = 0.0
            self.started = False
        else:
            selected = live if source != "daw" else np.zeros_like(live)
            if source != "live" and daw is not None:
                selected = selected + daw
            selected = np.clip(selected, -1, 1)
            if np.mean(selected**2) >= 1e-6:  # −60 dBFS RMS
                self.started = True
                self.quiet = 0
            else:
                self.quiet += 1
            if self.started:
                generated = self.generate(selected, role, style)
                check_frame(generated)
                self.pending.append(generated)
                if len(self.pending) > LEAD:
                    playing = keep_playing or self.quiet <= 2 * FPS
                    target = 10 ** (level_db / 20) if playing else 0.0
                    ramp = np.linspace(self.gain, target, SAMPLES, dtype=np.float32)
                    backing = self.pending.popleft() * ramp[:, None]
                    self.gain = target
        speakers = master * (backing if midi_only else live + backing)
        recording = speakers if daw is None else speakers + daw
        return speakers, recording, backing


def fixture(index: int) -> tuple[Frame, Frame]:
    """Create deterministic 120 BPM pitched pulses on two independent stereo buses."""
    t = (index * SAMPLES + np.arange(SAMPLES)) / RATE
    envelope = np.exp(-6 * (t % 0.5))
    live = 0.15 * envelope * np.sin(2 * np.pi * 220 * t)
    daw = 0.12 * envelope * np.sin(2 * np.pi * 330 * t)
    return np.column_stack([live, live]).astype("f"), np.column_stack([daw, daw]).astype("f")


def main() -> None:
    """Run a short local inference and steering check without using audio devices."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=Path(".magenta"))
    parser.add_argument("--output", type=Path, default=Path("output/mrt3-reference"))
    args = parser.parse_args()
    stream = Stream(load_generator(args.assets))
    sources: tuple[Source, ...] = ("live", "daw", "both")
    timings = []
    frames = []
    for i in range(15 * FPS):
        live, daw = fixture(i)
        if 6 * FPS <= i < 9 * FPS or i >= 12 * FPS:
            live.fill(0)
            daw.fill(0)
        start = time.perf_counter()
        frames.append(
            stream.process(
                live,
                daw,
                enabled=True,
                source=sources[min(2, i // (3 * FPS))],
                role="bass+drums" if i < 3 * FPS else "other" if i < 9 * FPS else "auto",
                style=DEFAULT_STYLE if i < 3 * FPS else "bright jazz piano",
                keep_playing=i >= 12 * FPS,
            )
        )
        timings.append(1_000 * (time.perf_counter() - start))
    speakers, recording, backing = (np.concatenate(arrays) for arrays in zip(*frames, strict=True))
    seconds = np.sqrt(np.mean(backing.reshape(-1, 2 * RATE) ** 2, axis=1))
    if min(seconds[1], seconds[4], seconds[10], seconds[14]) <= 1e-5 or np.any(
        backing[8 * RATE + SAMPLES : 9 * RATE]
    ):
        raise RuntimeError(f"MRT3 generation, silence or restart failed. Backing RMS {seconds}")
    import soundfile

    args.output.mkdir(exist_ok=True, parents=True)
    for name, audio in (("speakers", speakers), ("recording", recording), ("backing", backing)):
        soundfile.write(args.output / f"{name}.wav", audio, RATE, subtype="FLOAT")
    print(
        json.dumps(
            {
                "backing_rms_by_second": seconds.tolist(),
                "post_warmup_mean_ms": float(np.mean(timings[FPS:])),
                "post_warmup_p95_ms": float(np.percentile(timings[FPS:], 95)),
                "style_change_ms": timings[3 * FPS],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
