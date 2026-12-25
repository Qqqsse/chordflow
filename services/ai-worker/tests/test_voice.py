from __future__ import annotations

import numpy as np

from chordflow_worker.voice import STEP_MS, vocal_activity

RATE = 22_050


def tone(midi: float, seconds: float, vibrato: float = 0.0) -> np.ndarray:
    t = np.arange(int(RATE * seconds)) / RATE
    pitch = midi + vibrato * np.sin(2 * np.pi * 5.5 * t)
    phase = 2 * np.pi * np.cumsum(440 * 2 ** ((pitch - 69) / 12)) / RATE
    return np.sum([np.sin(k * phase) / k for k in range(1, 8)], axis=0) * 0.05


def test_a_moving_voice_stands_out_from_held_chords() -> None:
    chord = np.concatenate([sum(tone(n, 3.0) for n in (48, 60, 64, 67)) for _ in range(4)])
    song = chord.copy()
    song[int(3 * RATE) : int(9 * RATE)] += np.concatenate([tone(m, 1.0, 0.6) for m in (72, 74, 76) * 2])
    levels = vocal_activity(song.astype(np.float32), RATE)
    assert len(levels) == 12_000 // STEP_MS
    assert min(levels) >= 0 and max(levels) <= 100
    sung, silent = np.mean(levels[32:88]), np.mean(levels[:28] + levels[92:])
    assert sung > silent + 30


def test_silence_and_short_audio_have_a_flat_curve() -> None:
    assert vocal_activity(np.zeros(RATE, dtype=np.float32), RATE) == [0] * 10
    assert vocal_activity(np.zeros(10, dtype=np.float32), RATE) == []


def test_other_sample_rates_have_the_same_clock() -> None:
    assert len(vocal_activity(np.random.default_rng(1).normal(size=48_000), 48_000)) == 10
