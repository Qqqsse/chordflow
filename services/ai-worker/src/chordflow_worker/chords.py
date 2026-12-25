"""Beat-synchronous chord recognition with a key and bar model (M8-3).

Successor of the frame-by-frame `baseline.recognize`, still numpy only and
without learned weights. Following the published chord-recognition literature:

1. tuning estimate, then a log-frequency spectrum (3 bins per semitone);
2. note activations by non-negative least squares against harmonic note
   profiles, which keeps overtones from posing as chord tones;
3. onset strength, tempo by autocorrelation, beats by dynamic programming;
4. treble and bass chroma averaged per beat;
5. one Viterbi pass per key, metre and bar phase: chords prefer to change on
   the first beat of a bar and to belong to the key (borrowed chords allowed);
6. the bass note turns a triad into a slash chord when it is clearly not the root.

It reports chords, beats, key, metre and tempo as estimates; no confidence.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from .baseline import NO_CHORD, PITCH_CLASSES, ChordSegment, Samples
from .theory import Key, scale

Array = NDArray[np.float64]

LOW_NOTE, HIGH_NOTE = 28, 100
BINS = 3
FFT_SIZE, HOP = 8192, 1024
BLOCK = 256
WHITEN_FLOOR = 0.03


@dataclass(frozen=True)
class RecognizerConfig:
    #: Weight of the bass chroma relative to the treble chroma.
    bass_weight: float = 0.6
    #: Bonus for a chord of the key; borrowed chords get part of it.
    key_weight: float = 0.2
    borrowed: float = 0.4
    #: Cost of changing chord on the downbeat, on the middle beat of 4/4, and elsewhere.
    change_downbeat: float = 0.2
    change_middle: float = 0.5
    change_elsewhere: float = 1.0
    #: 4/4 is assumed unless 3/4 explains the chord changes better by this share.
    triple_margin: float = 0.02
    #: Beats quieter than this (dBFS RMS) have no chord.
    silence_db: float = -50.0
    #: Bass chroma needed to write a slash chord, and the most the root may still have.
    slash_bass: float = 0.7
    slash_root: float = 0.45
    #: Share of the note energy up to E3 that shows there is a bass line at all.
    slash_low_share: float = 0.15


@dataclass(frozen=True)
class Bar:
    start: float
    end: float
    #: Chord changes inside the bar, first beat first; empty for a silent bar.
    chords: tuple[str, ...]
    #: When each of `chords` begins, in seconds.
    starts: tuple[float, ...]


@dataclass(frozen=True)
class Analysis:
    segments: list[ChordSegment]
    bars: list[Bar]
    key: str | None
    beats_per_bar: int
    bpm: float | None


EMPTY = Analysis([], [], None, 4, None)


def _blocks(samples: Samples) -> tuple[NDArray[np.float32], int]:
    padded = np.pad(samples.astype(np.float32), (FFT_SIZE // 2, FFT_SIZE // 2))
    return padded, 1 + (len(padded) - FFT_SIZE) // HOP


def _spectrum(padded: NDArray[np.float32], frames: NDArray[np.int64]) -> Array:
    window = np.hanning(FFT_SIZE)
    cut = padded[np.arange(FFT_SIZE)[None, :] + HOP * frames[:, None]]
    return np.abs(np.fft.rfft(cut * window, axis=1))


def estimate_tuning(padded: NDArray[np.float32], count: int, freqs: Array) -> float:
    """Offset from A4 = 440 Hz in semitones (−0.5…0.5), from the strongest spectral peaks."""
    frames = np.unique(np.linspace(0, count - 1, min(count, 2 * BLOCK)).astype(np.int64))
    keep = (freqs > 100) & (freqs < 2000)
    spec = _spectrum(padded, frames)[:, keep]
    left, mid, right = spec[:, :-2], spec[:, 1:-1], spec[:, 2:]
    peak = (mid > left) & (mid > right) & (mid > np.percentile(spec, 95))
    if not peak.any():
        return 0.0
    a, b, c = (np.log(s[peak] + 1e-9) for s in (left, mid, right))
    shift = np.clip((a - c) / (2 * (a - 2 * b + c) - 1e-12), -0.5, 0.5)
    centre = np.broadcast_to(freqs[keep][1:-1], peak.shape)[peak]
    midi = 12 * np.log2((centre + shift * freqs[1]) / 440.0) + 69
    return float(np.angle(np.sum(np.exp(2j * np.pi * midi) * mid[peak])) / (2 * np.pi))


def _pitch_filters(freqs: Array, tuning: float) -> Array:
    midi = LOW_NOTE + (np.arange((HIGH_NOTE - LOW_NOTE) * BINS) - 1) / BINS + tuning
    centres = 440.0 * 2 ** ((midi - 69) / 12)
    width = np.maximum(centres * (2 ** (1 / (12 * BINS)) - 1), freqs[1])
    filters = np.clip(1 - np.abs(freqs[None, :] - centres[:, None]) / width[:, None], 0, None)
    return filters / filters.sum(axis=1, keepdims=True)


def _whiten(pitch: Array) -> Array:
    """Positive deviation from the local spectral mean, in local standard deviations."""
    kernel = np.hanning(12 * BINS + 3)[1:-1]
    kernel /= kernel.sum()
    pad = len(kernel) // 2
    size = pitch.shape[1] + 2 * pad + len(kernel) - 1
    response = np.fft.rfft(kernel, size)

    def smooth(values: Array) -> Array:
        wide = np.pad(values, ((0, 0), (pad, pad)), mode="edge")
        full = np.fft.irfft(np.fft.rfft(wide, size, axis=1) * response, size, axis=1)
        return full[:, 2 * pad : 2 * pad + pitch.shape[1]]

    mean = smooth(pitch)
    spread = np.sqrt(np.maximum(smooth(pitch**2) - mean**2, 1e-16))
    # Far below the loudest note there is only noise, which must not be scaled up to a note.
    spread = np.maximum(spread, WHITEN_FLOOR * pitch.max(axis=1, keepdims=True) + 1e-9)
    return np.where(pitch > mean, (pitch - mean) / spread, 0.0)


def _note_profiles(decay: float = 0.7, harmonics: int = 20) -> Array:
    notes = HIGH_NOTE - LOW_NOTE
    bins = np.arange(notes * BINS)
    profiles = np.zeros((notes, notes * BINS))
    for harmonic in range(1, harmonics + 1):
        centre = 1 + BINS * (np.arange(notes) + 12 * np.log2(harmonic))
        profiles += decay ** (harmonic - 1) * np.clip(
            1 - np.abs(bins[None, :] - centre[:, None]) / (BINS / 2), 0, None
        )
    return profiles


def _activations(pitch: Array, profiles: Array, iterations: int = 60) -> Array:
    """Non-negative least squares by multiplicative updates."""
    notes = np.full((len(pitch), len(profiles)), 0.1)
    target, gram = pitch @ profiles.T, profiles @ profiles.T
    for _ in range(iterations):
        notes *= target / (notes @ gram + 1e-9)
    return notes


def _features(samples: Samples, rate: int) -> tuple[Array, Array, Array]:
    """Note activations, loudness (dBFS) and onset strength per frame."""
    padded, count = _blocks(samples)
    freqs = np.fft.rfftfreq(FFT_SIZE, 1 / rate)
    filters = _pitch_filters(freqs, estimate_tuning(padded, count, freqs))
    profiles = _note_profiles()
    notes = np.zeros((count, len(profiles)))
    loudness, onset = np.zeros(count), np.zeros(count)
    gain = 1000.0 / (float(np.abs(samples).max()) * FFT_SIZE / 4 + 1e-9)
    previous: Array | None = None
    # In blocks: the spectrogram of a 15 minute song does not fit in memory comfortably.
    for first in range(0, count, BLOCK):
        frames = np.arange(first, min(first + BLOCK, count))
        spec = _spectrum(padded, frames)
        cut = padded[np.arange(FFT_SIZE)[None, :] + HOP * frames[:, None]]
        loudness[frames] = 20 * np.log10(np.sqrt(np.mean(cut**2, axis=1)) + 1e-12)
        notes[frames] = _activations(_whiten(spec @ filters.T), profiles)
        level = np.log1p(gain * spec)
        joined = np.vstack([level[:1] if previous is None else previous, level])
        rise = np.maximum(np.diff(joined, axis=0), 0).mean(axis=1)
        onset[frames] = rise
        previous = level[-1:]
    return notes, loudness, onset


def track_beats(onset: Array, frame: float) -> tuple[NDArray[np.int64], float | None]:
    """Beat frames and tempo; an even two-per-second grid when there is no pulse."""
    count = len(onset)
    fallback = np.arange(0, count, max(1, int(round(0.5 / frame))))
    size = int(1 / frame) | 1
    kernel = np.hanning(size + 2)[1:-1]
    strength = np.maximum(onset - np.convolve(onset, kernel / kernel.sum(), "same")[:count], 0)
    if count * frame < 4 or strength.std() < 1e-9:
        return fallback, None
    strength = strength / strength.std()
    spectrum = np.fft.rfft(strength, 2 * count)
    correlation = np.fft.irfft(np.abs(spectrum) ** 2)[:count]
    tempi = np.arange(60, 180, 0.25)
    lags = 60 / tempi / frame
    score = sum(np.interp(lags * m, np.arange(count), correlation) / m**0.5 for m in (1, 2, 3, 4))
    score = score * np.exp(-0.5 * (np.log2(tempi / 105) / 0.7) ** 2)
    period = float(lags[int(np.argmax(score))])

    reach = int(period)
    local = np.convolve(
        strength, np.exp(-0.5 * (np.arange(-reach, reach + 1) * 32 / period) ** 2), "same"
    )[:count]
    steps = np.arange(-int(round(2 * period)), -int(round(period / 2)) + 1)
    penalty = -100 * np.log(-steps / period) ** 2
    total, back = local.copy(), np.full(count, -1)
    for t in range(-int(steps[-1]), count):
        valid = steps >= -t
        options = total[t + steps[valid]] + penalty[valid]
        best = int(np.argmax(options))
        total[t] += options[best]
        back[t] = t + steps[valid][best]
    tail = max(0, count - reach)
    beat = tail + int(np.argmax(total[tail:]))
    beats = [beat]
    while back[beat] >= 0:
        beat = int(back[beat])
        beats.append(beat)
    if len(beats) < 4:
        return fallback, None
    found = np.array(beats[::-1])
    return found, float(60 / (np.median(np.diff(found)) * frame))


def _chord_templates() -> tuple[Array, Array]:
    """Treble (mean-free) and bass templates: 12 major triads, then 12 minor."""
    treble, bass = np.zeros((24, 12)), np.zeros((24, 12))
    for index in range(24):
        root, third = index % 12, 4 if index < 12 else 3
        treble[index, [(root + i) % 12 for i in (0, third, 7)]] = 1
        for interval, weight in ((0, 1.0), (7, 0.5), (third, 0.45), (10, 0.35)):
            bass[index, (root + interval) % 12] = weight
    treble -= treble.mean(axis=1, keepdims=True)
    return treble / np.linalg.norm(treble, axis=1, keepdims=True), bass


#: Semitones above the major tonic. I ii iii IV V vi, then common borrowed and secondary chords.
_DIATONIC = ((0, 0), (2, 1), (4, 1), (5, 0), (7, 0), (9, 1))
_BORROWED = ((5, 1), (2, 0), (4, 0), (10, 0), (8, 0), (9, 0))


def _key_bonus(tonic: int, config: RecognizerConfig) -> Array:
    bonus = np.zeros(24)
    for chords, weight in ((_DIATONIC, 1.0), (_BORROWED, config.borrowed)):
        for step, minor in chords:
            bonus[12 * minor + (tonic + step) % 12] = weight
    return config.key_weight * bonus


def _decode(emissions: Array, costs: Array) -> tuple[NDArray[np.int64], float]:
    count, states = emissions.shape
    score = emissions[0].copy()
    back = np.zeros((count, states), dtype=np.int64)
    for t in range(1, count):
        best = int(np.argmax(score))
        moved = score[best] - costs[t]
        back[t] = np.where(score >= moved, np.arange(states), best)
        score = np.maximum(score, moved) + emissions[t]
    path = np.zeros(count, dtype=np.int64)
    path[-1] = int(np.argmax(score))
    for t in range(count - 1, 0, -1):
        path[t - 1] = back[t, path[t]]
    return path, float(score.max())


def _best_path(
    emissions: Array, config: RecognizerConfig
) -> tuple[NDArray[np.int64], int, int, int]:
    """Chord per beat, major tonic, beats per bar and index of the first downbeat."""
    results: dict[int, tuple[float, NDArray[np.int64], int, int]] = {}
    beats = np.arange(len(emissions))
    for metre in (4, 3):
        for phase in range(metre):
            position = (beats - phase) % metre
            costs = np.full(len(beats), config.change_elsewhere)
            costs[position == 0] = config.change_downbeat
            if metre == 4:
                costs[position == 2] = config.change_middle
            for tonic in range(12):
                path, score = _decode(emissions + _key_bonus(tonic, config), costs)
                if metre not in results or score > results[metre][0]:
                    results[metre] = (score, path, tonic, phase)
    metre = 3 if results[3][0] > results[4][0] * (1 + config.triple_margin) else 4
    _, path, tonic, phase = results[metre]
    return path, tonic, metre, phase


def _name_key(tonic: int, path: NDArray[np.int64], silent: NDArray[np.bool_]) -> Key:
    """The major key or its relative minor, whichever tonic and dominant sound longer."""
    share = np.bincount(path[~silent], minlength=24)
    relative = (tonic + 9) % 12
    major = share[tonic] + 0.5 * share[(tonic + 7) % 12]
    minor = share[12 + relative] + 0.5 * (share[(tonic + 4) % 12] + share[12 + (tonic + 4) % 12])
    names = ("C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
    minors = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B")
    return Key(minors[relative], True) if minor > major else Key(names[tonic], False)


def spell(pitch_class: int, key: Key) -> str:
    """Note name in the key: scale notes as the key writes them, others by its direction."""
    notes = scale(key)
    for note in notes:
        if (_natural(note)) == pitch_class:
            return note
    if any(note.endswith("b") for note in notes):
        return ("C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B")[pitch_class]
    return PITCH_CLASSES[pitch_class]


def _natural(note: str) -> int:
    base = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[note[0]]
    return (base + note.count("#") - note[1:].count("b")) % 12


def _slash(root: int, minor: bool, bass: Array, config: RecognizerConfig) -> int | None:
    """Bass pitch class when it is clearly a third, fifth or seventh instead of the root."""
    note = int(np.argmax(bass))
    allowed = (3 if minor else 4, 7, 10)
    if (note - root) % 12 not in allowed or bass[note] < config.slash_bass:
        return None
    return note if bass[root] <= config.slash_root else None


def analyze(
    samples: Samples, rate: int, config: RecognizerConfig = RecognizerConfig()
) -> Analysis:
    if len(samples) == 0:
        return EMPTY
    duration = len(samples) / rate
    frame = HOP / rate
    notes, loudness, onset = _features(samples, rate)
    beats, bpm = track_beats(onset, frame)
    edges = np.append(beats, len(notes))

    midi = np.arange(LOW_NOTE, HIGH_NOTE)
    fold = np.eye(12)[midi % 12]
    treble = (notes * np.exp(-0.5 * ((midi - 64) / 9.0) ** 2)) @ fold
    low_share = notes[:, midi <= 52].sum(axis=1) / (notes.sum(axis=1) + 1e-9)
    bass = (notes * np.exp(-0.5 * ((midi - 40) / 6.0) ** 2)) @ fold

    def per_beat(values: Array) -> Array:
        return np.array([values[a:b].mean(axis=0) for a, b in zip(edges, edges[1:])])

    def unit(values: Array) -> Array:
        return values / (np.linalg.norm(values, axis=1, keepdims=True) + 1e-9)

    silent = np.asarray(per_beat(loudness) < config.silence_db)
    if silent.all():
        return Analysis([ChordSegment(0.0, duration, NO_CHORD)], [], None, 4, None)
    treble, bass, low_share = per_beat(treble), unit(per_beat(bass)), per_beat(low_share)
    treble_templates, bass_templates = _chord_templates()
    match = unit(treble - treble.mean(axis=1, keepdims=True)) @ treble_templates.T
    emissions = match + config.bass_weight * (bass @ bass_templates.T)
    emissions[silent] = 0.0
    path, tonic, metre, phase = _best_path(emissions, config)
    key = _name_key(tonic, path, silent)

    # The first beat also covers what comes before it.
    times = np.append(beats * frame, duration)
    times[0] = 0.0
    times = np.minimum(times, duration)

    labels = [NO_CHORD] * len(path)
    downbeats = (np.arange(len(path)) - phase) % metre == 0
    start = 0
    for t in range(1, len(path) + 1):
        # The bass is read per bar: the same chord often moves its bass at the bar line.
        if t < len(path) and path[t] == path[start] and silent[t] == silent[start] and not downbeats[t]:
            continue
        if not silent[start]:
            root, minor = int(path[start]) % 12, bool(path[start] >= 12)
            low = None
            if low_share[start:t].mean() >= config.slash_low_share:
                low = _slash(root, minor, bass[start:t].mean(axis=0), config)
            label = spell(root, key) + ("m" if minor else "")
            labels[start:t] = [label if low is None else f"{label}/{spell(low, key)}"] * (t - start)
        start = t

    segments: list[ChordSegment] = []
    for i, label in enumerate(labels):
        if segments and segments[-1].label == label:
            segments[-1] = ChordSegment(segments[-1].start, float(times[i + 1]), label)
        else:
            segments.append(ChordSegment(float(times[i]), float(times[i + 1]), label))
    return Analysis(segments, _bars(labels, times, metre, phase), key.name, metre, bpm)


def _bars(labels: Sequence[str], times: Array, metre: int, phase: int) -> list[Bar]:
    bars: list[Bar] = []
    for first in range(phase - metre if phase else 0, len(labels), metre):
        span = range(max(first, 0), min(first + metre, len(labels)))
        chords: list[str] = []
        starts: list[float] = []
        for i in span:
            if labels[i] != NO_CHORD and (not chords or chords[-1] != labels[i]):
                chords.append(labels[i])
                starts.append(float(times[i]))
        end = float(times[span[-1] + 1])
        bars.append(Bar(float(times[span[0]]), end, tuple(chords), tuple(starts)))
    return bars


def recognize(
    samples: Samples, rate: int, config: RecognizerConfig = RecognizerConfig()
) -> list[ChordSegment]:
    """Chord segments covering the whole signal."""
    return analyze(samples, rate, config).segments
