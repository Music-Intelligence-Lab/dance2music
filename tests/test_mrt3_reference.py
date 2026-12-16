"""Device-free MRT3 contracts. The fake stream exposes exactly what reached the model."""

import numpy as np
import pytest

from native.mrt3.reference import DEFAULT_STYLE, SAMPLES, Frame, Source, Stream


def block(value: float) -> Frame:
    return np.full((SAMPLES, 2), value, dtype=np.float32)


class FakeModel:
    def __init__(self) -> None:
        self.calls: list[tuple[Frame, str, str]] = []

    def __call__(self, audio: Frame, role: str, style: str) -> Frame:
        self.calls.append((audio, role, style))
        return block(0.4)


@pytest.mark.parametrize(
    ("source", "midi_only", "expected"),
    [("live", False, 0.1), ("daw", False, 0.2), ("both", False, 0.3), (None, True, 0.2)],
)
def test_source_and_master(source: Source | None, midi_only: bool, expected: float) -> None:
    model = FakeModel()
    stream = Stream(model)
    dry = 0.0 if midi_only else 0.1
    for i in range(8):
        speakers, recording, backing = stream.process(
            block(0.1), block(0.2), source=source, enabled=True, master=0.5, midi_only=midi_only
        )
        selected, role, style = model.calls[-1]
        np.testing.assert_allclose(selected, expected, atol=1e-7)
        assert (role, style) == ("bass+drums", DEFAULT_STYLE)
        np.testing.assert_allclose(speakers, (backing + dry) * 0.5, atol=1e-7)
        np.testing.assert_allclose(recording, speakers + 0.2, atol=1e-7)
        if i < 6:
            assert not backing.any()
        elif i == 6:
            assert backing[0, 0] == 0
            assert backing[-1, 0] == pytest.approx(0.4 * 10**-0.3)
        else:
            np.testing.assert_allclose(backing, 0.4 * 10**-0.3, atol=1e-7)


def test_off_disconnected_and_reenabled() -> None:
    model = FakeModel()
    stream = Stream(model)
    for _ in range(10):
        stream.process(block(0.1), block(0.2), enabled=True)
    speakers, recording, _ = stream.process(block(0.1), block(0.2))
    np.testing.assert_array_equal(speakers, block(0.1))
    np.testing.assert_allclose(recording, 0.3)
    speakers, recording, _ = stream.process(block(0.1), enabled=True, midi_only=True)
    assert not speakers.any()
    assert not recording.any()
    assert len(model.calls) == 10
    _, _, backing = stream.process(block(0.1), enabled=True)
    assert not backing.any()


def test_live_edits_and_clipping() -> None:
    model = FakeModel()
    stream = Stream(model)
    stream.process(block(0.9), enabled=True)
    _, recording, _ = stream.process(
        block(0.9), block(0.3), enabled=True, role="auto", style="piano", source="both"
    )
    selected, role, style = model.calls[-1]
    assert (role, style) == ("auto", "piano")
    np.testing.assert_array_equal(selected, block(1.0))
    # Clipping belongs to the model input only. Preserve headroom in the float mix.
    np.testing.assert_allclose(recording, 1.2)


@pytest.mark.parametrize("keep", [False, True])
def test_wait_fade_and_resume(keep: bool) -> None:
    model = FakeModel()
    stream = Stream(model)
    stream.process(block(0.0005), enabled=True, keep_playing=keep)
    assert not model.calls
    stream.process(block(0.1), enabled=True)
    for i in range(52):
        _, _, backing = stream.process(block(0), enabled=True, keep_playing=keep)
        if i == 49:
            assert backing[-1, 0] > 0
        if i == 50:
            assert backing[0, 0] > 0
            assert bool(backing[-1, 0]) == keep
        if i == 51:
            assert bool(backing.any()) == keep
    _, _, backing = stream.process(block(0.1), enabled=True)
    assert backing[-1, 0] > 0


def test_invalid_audio_rejected_before_inference() -> None:
    model = FakeModel()
    stream = Stream(model)
    for frame in (block(0.1)[:-1], block(float("nan")), block(float("inf"))):
        with pytest.raises(ValueError, match="1920 stereo samples"):
            stream.process(frame, enabled=True)
    assert not model.calls


def test_invalid_model_output_rejected() -> None:
    stream = Stream(lambda audio, role, style: block(float("nan")))
    with pytest.raises(ValueError, match="finite"):
        stream.process(block(0.1), enabled=True)


def test_keep_playing_never_starts_without_selected_input() -> None:
    model = FakeModel()
    stream = Stream(model)
    for _ in range(60):
        _, recording, backing = stream.process(
            block(0.1), source="daw", enabled=True, keep_playing=True
        )
        assert not backing.any()
        np.testing.assert_array_equal(recording, block(0.1))
    assert not model.calls
