"""Where somebody seems to be singing, without a learned model (ADR-007).

A held instrument note keeps its partials still; a voice slides, vibrates and
changes vowels, so its spectral peaks keep moving. Each 20 ms frame is scored by
how much peaked energy between 250 Hz and 4 kHz exceeds both its neighbours in
frequency and its own median over half a second. The result is a relative curve
used to place timed lyrics on a recording, not a voice detector.
"""

from __future__ import annotations

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

from .baseline import Samples
from .chords import Array

STEP_MS = 100
FRAME_MS, WINDOW_MS = 20, 46
LOW_HZ, HIGH_HZ = 250.0, 4000.0
#: Frames of the median over time, bins of the median over frequency, frames of smoothing.
STEADY_FRAMES, NEIGHBOUR_BINS, SMOOTH_FRAMES = 25, 9, 9
BLOCK = 2000


def _median(values: Array, width: int) -> Array:
    """Running median over the last axis, edges repeated."""
    pad = [(0, 0)] * (values.ndim - 1) + [(width // 2, width // 2)]
    return np.asarray(
        np.median(sliding_window_view(np.pad(values, pad, mode="edge"), width, axis=-1), axis=-1)
    )


def vocal_activity(samples: Samples, rate: int) -> list[int]:
    """One level per `STEP_MS`: the percentile (0–100) of that moment within the song."""
    hop, size = rate * FRAME_MS // 1000, rate * WINDOW_MS // 1000
    per_step = STEP_MS // FRAME_MS
    padded = np.pad(np.asarray(samples, dtype=np.float32), (size // 2, size))
    steps = len(samples) // (hop * per_step)
    count = steps * per_step
    peak = float(np.abs(padded).max())
    if count == 0 or peak == 0.0:
        return [0] * steps
    freqs = np.fft.rfftfreq(size, 1 / rate)
    band = (freqs >= LOW_HZ) & (freqs < HIGH_HZ)
    window = np.hanning(size)
    floor = 1e-4 * peak * size / 4

    level = np.empty((count, int(band.sum())), dtype=np.float32)
    for first in range(0, count, BLOCK):
        frames = np.arange(first, min(first + BLOCK, count))
        cut = padded[np.arange(size)[None, :] + hop * frames[:, None]]
        level[frames] = np.log(np.abs(np.fft.rfft(cut * window, axis=1))[:, band] + floor)

    score = np.empty(count)
    half = STEADY_FRAMES // 2
    for first in range(0, count, BLOCK):
        last = min(first + BLOCK, count)
        around = np.clip(np.arange(first - half, last + half), 0, count - 1)
        here = level[first:last]
        steady = np.median(sliding_window_view(level[around], STEADY_FRAMES, axis=0), axis=-1)
        moving = np.maximum(here - steady, 0)
        peaked = np.maximum(here - _median(here, NEIGHBOUR_BINS), 0)
        score[first:last] = (moving * peaked).mean(axis=1)

    kernel = np.ones(SMOOTH_FRAMES) / SMOOTH_FRAMES
    smooth = np.convolve(np.pad(score, SMOOTH_FRAMES // 2, mode="edge"), kernel, "valid")
    curve = smooth.reshape(steps, per_step).mean(axis=1)
    # Equal moments share a percentile, so a flat curve stays flat.
    ordered = np.sort(curve)
    below = np.searchsorted(ordered, curve, side="left")
    return [int(v) for v in np.rint(100 * below / max(1, steps - 1))]
