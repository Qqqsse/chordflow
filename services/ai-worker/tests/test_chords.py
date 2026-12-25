"""Beat-synchronous recogniser: synthetic signals only, floors rather than quality claims."""

from __future__ import annotations

import numpy as np
import pytest

from chordflow_worker.baseline import Samples
from chordflow_worker.chords import _slash, analyze, estimate_tuning, recognize, spell
from chordflow_worker.chords import RecognizerConfig, _blocks, FFT_SIZE
from chordflow_worker.evaluate import RATE, overlap_accuracy, run_synthetic_suite, synth_progression
from chordflow_worker.theory import Key


def tones(midi: list[float], seconds: float) -> Samples:
    t = np.arange(int(seconds * RATE)) / RATE
    wave = sum(np.sin(2 * np.pi * 440 * 2 ** ((m - 69) / 12) * t) for m in midi)
    return (0.1 * np.exp(-t) * wave).astype(np.float32)


@pytest.mark.parametrize(
    ("chords", "seconds", "key"),
    [
        ("C G Am F", 2.0, "C"),
        ("Bb F Gm Eb", 2.0, "Bb"),
        ("D A Bm G", 2.4, "D"),
        ("E B C#m A", 3.0, "E"),
        ("Am F C G", 1.6, None),
    ],
)
def test_four_chord_songs(chords: str, seconds: float, key: str | None) -> None:
    signal, reference = synth_progression([(c, seconds) for c in chords.split()] * 3, snr_db=20)
    result = analyze(signal, RATE)
    assert overlap_accuracy(reference, result.segments) >= 0.9
    # Am F C G is as much A minor as C major.
    assert result.key == key if key is not None else result.key in ("Am", "C")


def test_synthetic_suite_floor() -> None:
    results = run_synthetic_suite(recognize)
    assert all(r["accuracy"] >= 0.9 for r in results.values())  # type: ignore[operator]


def test_bars_tempo_and_coverage() -> None:
    beat = 0.5
    chords = [("C", "C"), ("F", "F"), ("G", "G"), ("C", "C")] * 3
    signal, _ = synth_progression([(c, beat) for pair in chords for c in pair * 2])
    result = analyze(signal, RATE)
    assert result.bpm == pytest.approx(120, rel=0.03)
    assert result.beats_per_bar == 4
    assert [b.chords for b in result.bars][:4] == [("C",), ("F",), ("G",), ("C",)]
    assert all(len(b.starts) == len(b.chords) for b in result.bars)
    assert result.segments[0].start == 0.0
    assert result.segments[-1].end == pytest.approx(len(signal) / RATE)
    assert all(a.end == b.start for a, b in zip(result.segments, result.segments[1:]))


def test_three_four_time() -> None:
    signal, _ = synth_progression([(c, 0.5) for c in "C F G C Am F G C".split() for _ in range(3)])
    assert analyze(signal, RATE).beats_per_bar == 3


def test_silence_and_empty_audio() -> None:
    silent = analyze(np.zeros(RATE * 3, dtype=np.float32), RATE)
    assert [s.label for s in silent.segments] == ["N"] and silent.bars == [] and silent.key is None
    assert analyze(np.zeros(0, dtype=np.float32), RATE).segments == []
    assert analyze(tones([60, 64, 67], 0.3), RATE).segments[-1].end == pytest.approx(0.3, abs=0.001)


def test_bass_note_makes_a_slash_chord() -> None:
    # C | G/D | Am | G, struck on every beat at 120 bpm.
    bars = ([36, 60, 64, 67], [38, 67, 71, 74], [45, 60, 64, 69], [43, 67, 71, 74])
    signal = np.concatenate([tones(list(bar), 0.5) for bar in bars * 3 for _ in range(4)])
    assert [s.label for s in recognize(signal, RATE)] == ["C", "G/D", "Am", "G"] * 3


def test_an_unclear_bass_is_not_a_slash_chord() -> None:
    config = RecognizerConfig()
    bass = np.zeros(12)
    bass[[0, 7]] = 0.7
    assert _slash(0, False, bass, config) is None
    bass[0] = 0.1
    assert _slash(0, False, bass, config) == 7
    # A passing note outside the chord is not written either.
    assert _slash(0, False, np.eye(12)[2], config) is None


@pytest.mark.parametrize("cents", [-30, 0, 25])
def test_tuning(cents: int) -> None:
    padded, count = _blocks(tones([m + cents / 100 for m in (57, 60, 64, 69)], 3.0))
    found = estimate_tuning(padded, count, np.fft.rfftfreq(FFT_SIZE, 1 / RATE))
    assert found == pytest.approx(cents / 100, abs=0.06)


def test_spelling_follows_the_key() -> None:
    assert [spell(p, Key("Bb", False)) for p in (10, 3, 6, 8)] == ["Bb", "Eb", "Gb", "Ab"]
    assert [spell(p, Key("E", False)) for p in (1, 8, 3)] == ["C#", "G#", "D#"]
    assert spell(10, Key("C", False)) == "Bb"
