# MRT3 Python streaming reference

Use Apple Silicon with Metal and the assets prepared by `python live.py --offline`.
Run these commands from the repository root in a separate Python 3.12 environment.
The first two commands install the reference dependencies. The tests and inference
read local files only.

```sh
uv venv --python 3.12 /tmp/d2m-mrt3-ref
uv pip install --python /tmp/d2m-mrt3-ref/bin/python -r native/mrt3/requirements.txt pytest ruff mypy
source /tmp/d2m-mrt3-ref/bin/activate
python -m pytest -q --rootdir=tests --confcutdir=tests -c /dev/null tests/test_mrt3_reference.py
ruff format --check native/mrt3/reference.py tests/test_mrt3_reference.py
ruff check native/mrt3/reference.py tests/test_mrt3_reference.py
mypy --python-version 3.12 --explicit-package-bases native/mrt3/reference.py tests/test_mrt3_reference.py
python -m native.mrt3.reference --assets .magenta
```

The asset directory must contain `models/mrt3_base`, `resources/musiccoca`
and the two SpectroStream step encoder files under `resources/spectrostream`.
The reference uses Google's [Python streaming API](https://github.com/magenta/magenta-realtime/blob/2adbefaa4d312f8f795deb201d239560e58370eb/docs/audio_to_audio.md)
and [anticipation convention](https://github.com/magenta/magenta-realtime/blob/2adbefaa4d312f8f795deb201d239560e58370eb/examples/hello_a2a/HelloA2aProcessor.h).
It runs synchronously without opening any input or output device. Its clock is
the frame number. Live schedules the same behavior against its Web Audio clock.

## Streaming contract

- Feed `Stream.process` a 1,920-sample stereo frame at 48 kHz every 40 ms.
  Supply the post-fader, pre-master Live mix and an optional DAW return separately.
  Both adds the two buses and clamps the model input to ±1. A missing DAW-only
  signal produces no backing. An absent return in Both leaves the Live input.
- The dry instrument plays immediately unless routed to MIDI only. MRT3 can
  still play in MIDI-only mode. Master gain applies to the dry and backing sum.
  The separate recording output adds the connected DAW return once. Neither the
  recorded mix nor a microphone signal is available to the model.
- A new stream waits for the first frame at or above −60 dBFS RMS.
  Fade mode starts a 40 ms ramp to zero after 50 consecutive quiet frames.
  Keep playing leaves gain open through rests. Retain model state across
  changes in role and applied prompt. Create a fresh generator per performance.
- The model predicts eight frames ahead. Encoder and decoder each consume
  one frame. Schedule backing six frames (240 ms) after the corresponding input
  frame starts. After collection, 200 ms remain for inference and transport,
  with a sustained budget of 40 ms per frame. The Python step encoder returns
  no audio on its priming frame.

## Reproducible check

The script writes float WAVs for speakers, recording and isolated backing under
`output/mrt3-reference/`. The fixture uses 120 BPM pulses at 220 Hz (Live) and
330 Hz (DAW). At three seconds the source changes to DAW and the prompt and role
change from the defaults to “bright jazz piano” and Other. At six seconds both
inputs fall silent. At nine seconds both return with automatic role. At twelve
seconds a second rest checks Keep playing. The script checks for generated audio,
muting and restart and prints RMS by second and post-warmup timings. It uses MLX
seed 42, mapper seed 0, six style tokens, temperature 1.0, top-k 30 and guidance
scales of 1.4 for style, 0.6 for audio and 3.6 for role.

### Local validation on 2026-12-16

The 375-frame run on an M3 Ultra used Python 3.12.13, Magenta RT 3.0.0 from
the pinned commit, MLX 0.32.1 and NumPy 2.3.5. After the first second the
mean frame took 27.57 ms and the 95th percentile took 27.92 ms. The synchronous
prompt change took 311.75 ms, beyond the 200 ms budget. The native helper must
encode the new text asynchronously and retain the old style until ready.
The first rest produced exact zeros after the fade, and the final second of the
second rest retained backing at 0.0241 RMS. All 11 device-free checks passed.

A separate conditioning check cloned the state after 50 frames of Live input,
reseeded MLX to 123 and generated the next 25 frames for each comparison. Repeating
the same conditions reproduced all 96,000 stereo sample values exactly. Changing
only the role to Other, only the prompt to “bright jazz piano” or only the input
to DAW produced RMS differences of 0.06715, 0.06102 and 0.03762, respectively.
These measurements establish signal response. Musical quality and real interface
latency require a listening session.
