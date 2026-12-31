"""Beat-synchronous recogniser: synthetic signals only, floors rather than quality claims."""

from __future__ import annotations

import numpy as np
import pytest

from chordflow_worker.baseline import ChordSegment, Samples
from chordflow_worker.chords import CHORDS, FFT_SIZE, HOP, _blocks, analyze, estimate_tuning
from chordflow_worker.chords import recognize, spell, symbol, track_beats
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
    # Four long chords without any pulse are placed a beat early at worst.
    assert results.pop("major_minor_pairs")["accuracy"] >= 0.8  # type: ignore[operator]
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


def test_no_bass_line_no_slash_chord() -> None:
    # The same G triad over its fifth, high up: nobody plays a bass here.
    bars = ([60, 64, 67], [62, 67, 71], [60, 64, 69], [62, 67, 71])
    signal = np.concatenate([tones(list(bar), 0.5) for bar in bars * 3 for _ in range(4)])
    assert not any("/" in s.label for s in recognize(signal, RATE))
    inverted = next(c for c in CHORDS if c.root == 7 and c.bass == 2 and c.quality.suffix == "")
    assert symbol(inverted, Key("C", False)) == "G/D"
    assert symbol(inverted, Key("C", False), bass_line=False) == "G"


@pytest.mark.parametrize(
    "chords",
    [
        "Dm7 G Cmaj7 Am",
        "Cmaj7 Em7 Fmaj7 G",
        "Am F#m7b5 Dm7 E7",
        "C Fmaj7 Gsus4 G",
        "C Fadd9 G Am",
    ],
)
def test_sevenths_and_suspensions(chords: str) -> None:
    signal, reference = synth_progression([(c, 2.0) for c in chords.split()] * 3, snr_db=20)
    assert overlap_accuracy(reference, recognize(signal, RATE)) >= 0.9


def test_a_passing_ninth_over_the_tonic_is_taken_for_melody() -> None:
    bars = ([36, 60, 64, 67], [41, 60, 65, 69], [43, 62, 67, 71], [36, 60, 64, 67])
    beats = [tones([*bar, top], 0.5) for bar in bars * 3 for top in (74, 72, 74, 72)]
    assert "Cadd9" not in {s.label for s in recognize(np.concatenate(beats), RATE)}


def test_a_seventh_over_its_third_is_not_half_diminished() -> None:
    # G, A7/C#, C, D in G: the A7 has its G, but no B.
    bars = ([43, 62, 67, 71], [37, 64, 67, 69], [36, 60, 64, 67], [38, 62, 66, 69])
    signal = np.concatenate([tones(bar, 0.5) for bar in bars * 3 for _ in range(4)])
    assert {s.label for s in recognize(signal, RATE)} == {"G", "A/C#", "C", "D"}


def test_a_passing_melody_note_does_not_make_a_seventh() -> None:
    # C major with a melody that touches Bb and B for one beat each.
    melody = (72, 71, 70, 67)
    bars = ([36, 60, 64, 67], [41, 60, 65, 69], [43, 62, 67, 71], [36, 60, 64, 67])
    beats = [tones([*bar, top], 0.5) for bar in bars * 3 for top in melody]
    assert {s.label for s in recognize(np.concatenate(beats), RATE)} == {"C", "F", "G"}


def test_bars_recover_after_an_irregular_bar() -> None:
    """One bar of two beats in the middle must not shift every bar after it."""
    bars = [("C", 4), ("F", 4), ("G", 4), ("Am", 4)] * 3
    bars += [("F", 2)]
    bars += [("C", 4), ("G", 4), ("Am", 4), ("F", 4)] * 3
    beats = [(chord, 0.5) for chord, count in bars for _ in range(count)]
    signal, _ = synth_progression(beats)
    found = np.array([bar.start for bar in analyze(signal, RATE).bars])
    expected = 0.5 * np.cumsum([0] + [count for _, count in bars])[:-1]
    assert all(np.abs(found - start).min() < 0.12 for start in expected)
    assert len(found) <= len(bars) + 1


def test_a_repeated_passage_helps_a_noisy_one() -> None:
    song = [(c, 2.0) for c in "C Em F G Am Em F G".split()]
    clean, _ = synth_progression(song)
    noisy, reference = synth_progression(song, snr_db=-6, seed=3)
    together = [s for s in recognize(np.concatenate([clean, clean, noisy]), RATE)]
    offset = 2 * len(clean) / RATE
    shifted = [ChordSegment(s.start - offset, s.end - offset, s.label) for s in together]
    alone = overlap_accuracy(reference, recognize(noisy, RATE))
    assert overlap_accuracy(reference, shifted) >= max(0.9, alone)


def test_beats_follow_a_slowly_changing_tempo_but_not_off_beats() -> None:
    frame = HOP / RATE
    # From 100 to 110 beats per minute over a minute, with a loud off-beat now and then.
    periods = 60 / np.linspace(100, 110, 100)
    times = np.cumsum(periods)
    onset = np.zeros(int(times[-1] / frame) + 20)
    onset[np.round(times / frame).astype(int)] = 1.0
    onset[np.round((times[::9] + periods[::9] / 2) / frame).astype(int)] = 1.5
    beats, bpm = track_beats(onset, frame)
    assert bpm == pytest.approx(105, rel=0.05)
    found = beats * frame
    late = np.array([np.abs(found - t).min() for t in times[2:-2]])
    assert np.mean(late < 0.07) >= 0.9


@pytest.mark.parametrize("cents", [-30, 0, 25])
def test_tuning(cents: int) -> None:
    padded, count = _blocks(tones([m + cents / 100 for m in (57, 60, 64, 69)], 3.0))
    found = estimate_tuning(padded, count, np.fft.rfftfreq(FFT_SIZE, 1 / RATE))
    assert found == pytest.approx(cents / 100, abs=0.06)


def test_spelling_follows_the_key() -> None:
    assert [spell(p, Key("Bb", False)) for p in (10, 3, 6, 8)] == ["Bb", "Eb", "Gb", "Ab"]
    assert [spell(p, Key("E", False)) for p in (1, 8, 3)] == ["C#", "G#", "D#"]
    assert spell(10, Key("C", False)) == "Bb"
