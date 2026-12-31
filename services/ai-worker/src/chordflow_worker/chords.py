"""Beat-synchronous chord recognition with a key and bar model (M8-3).

Successor of the frame-by-frame `baseline.recognize`, still numpy only and
without learned weights. Following the published chord-recognition literature:

1. tuning estimate, then a log-frequency spectrum (3 bins per semitone);
2. note activations by non-negative least squares against harmonic note
   profiles, which keeps overtones from posing as chord tones;
3. onset strength, tempo by autocorrelation, beats by dynamic programming;
4. notes averaged per beat, and with the same beat of passages that repeat;
5. one Viterbi pass per key and metre over chord, bass note and place in the bar
   together: chords prefer to change on the first beat of a bar and to belong to
   the key (borrowed chords allowed), and a bar may be cut short or prolonged.

Known chords: major, minor, 7, maj7, m7, m7b5, sus4, add9, and major or minor
over their third, fifth or minor seventh. Richer chords cost a little, so that a
melody note does not turn every triad into one.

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
    """Weights in units of cosine similarity per beat."""

    #: Weight of the bass note relative to the chord above it.
    bass_weight: float = 1.3
    #: Bonus for a chord of the key; borrowed chords get part of it.
    key_weight: float = 0.2
    borrowed: float = 0.5
    #: A key chord whose seventh lies outside the key.
    foreign_seventh: float = 0.3
    #: What the evidence for a richer chord or another bass note must exceed.
    seventh_cost: float = 0.05
    dominant_cost: float = 0.1
    half_diminished_cost: float = 0.25
    suspended_cost: float = 0.2
    added_ninth_cost: float = 0.08
    third_bass_cost: float = 0.1
    other_bass_cost: float = 0.15
    #: How much a seventh (or ninth) weighs in a chord whose other notes weigh 1.
    seventh_share: float = 0.8
    #: Cost of changing chord on the downbeat, on the middle beat of 4/4, and elsewhere.
    change_downbeat: float = 0.2
    change_middle: float = 0.5
    change_elsewhere: float = 1.2
    #: Cost of a bar that is shorter or longer than the others.
    irregular_bar: float = 3.0
    #: 4/4 is assumed unless 3/4 explains the chord changes better by this share.
    triple_margin: float = 0.02
    #: Repeats: beats compared on each side, least similarity, most repeats used, their weight.
    repeat_reach: int = 16
    repeat_similarity: float = 0.7
    repeat_count: int = 4
    repeat_weight: float = 0.5
    #: Beats quieter than this (dBFS RMS) have no chord.
    silence_db: float = -50.0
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


#: How strictly beats keep the tempo of the song; loose beats slip onto strong off-beats.
TIGHTNESS = 400.0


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
    penalty = -TIGHTNESS * np.log(-steps / period) ** 2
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


@dataclass(frozen=True)
class Quality:
    suffix: str
    intervals: tuple[int, ...]
    #: Bass notes it is written with, in semitones above the root.
    basses: tuple[int, ...] = (0,)

    @property
    def minor(self) -> bool:
        return 3 in self.intervals

    @property
    def added(self) -> int | None:
        """The seventh or ninth on top of the triad."""
        return self.intervals[3] if len(self.intervals) > 3 else None


_QUALITIES = (
    Quality("", (0, 4, 7), (0, 4, 7, 10)),
    Quality("m", (0, 3, 7), (0, 3, 7, 10)),
    Quality("7", (0, 4, 7, 10)),
    Quality("maj7", (0, 4, 7, 11)),
    Quality("m7", (0, 3, 7, 10)),
    Quality("m7b5", (0, 3, 6, 10)),
    Quality("sus4", (0, 5, 7)),
    Quality("add9", (0, 4, 7, 2)),
    # A seventh over its third (A7/C#) is written as the plain triad over its third.
    Quality("", (0, 4, 7, 10), (4,)),
)


@dataclass(frozen=True)
class Chord:
    root: int
    quality: Quality
    bass: int

    @property
    def inverted(self) -> bool:
        return self.bass != self.root


CHORDS = tuple(
    Chord(root, quality, (root + bass) % 12)
    for quality in _QUALITIES
    for bass in quality.basses
    for root in range(12)
)


def _chord_cost(chord: Chord, config: RecognizerConfig) -> float:
    cost = {
        "7": config.dominant_cost,
        "maj7": config.seventh_cost,
        "m7": config.seventh_cost,
        "m7b5": config.half_diminished_cost,
        "sus4": config.suspended_cost,
        "add9": config.added_ninth_cost,
    }.get(chord.quality.suffix, 0.0)
    if not chord.inverted:
        return cost
    third = (chord.bass - chord.root) % 12 in (3, 4)
    return cost + (config.third_bass_cost if third else config.other_bass_cost)


def _templates(config: RecognizerConfig) -> tuple[Array, Array, Array]:
    """Treble templates (mean-free), bass templates and cost of every chord."""
    treble, bass = np.zeros((len(CHORDS), 12)), np.zeros((len(CHORDS), 12))
    for row, chord in enumerate(CHORDS):
        for i, interval in enumerate(chord.quality.intervals):
            treble[row, (chord.root + interval) % 12] = config.seventh_share if i == 3 else 1.0
        if (chord.bass - chord.root) % 12 == 10:
            treble[row, chord.bass] = config.seventh_share
        if not chord.inverted:
            # A bass line on the root also passes through the third and the fifth.
            bass[row, (chord.root + chord.quality.intervals[1]) % 12] = 0.3
            bass[row, (chord.root + 7) % 12] = 0.4
        bass[row, chord.bass] = 1.0
    treble -= treble.mean(axis=1, keepdims=True)
    treble /= np.linalg.norm(treble, axis=1, keepdims=True)
    return treble, bass, np.array([_chord_cost(chord, config) for chord in CHORDS])


#: (semitones above the major tonic, minor?): I ii iii IV V vi, then borrowed and secondary chords.
_DIATONIC = {(0, False), (2, True), (4, True), (5, False), (7, False), (9, True)}
_BORROWED = {(5, True), (2, False), (4, False), (10, False), (8, False), (9, False)}
_MAJOR_SCALE = frozenset((0, 2, 4, 5, 7, 9, 11))
#: vii7b5 of the key, and #ivm7b5, the common way into the dominant.
_HALF_DIMINISHED = {11: 0.8, 6: 0.5}


def _key_bonus(tonic: int, config: RecognizerConfig) -> Array:
    def fit(chord: Chord) -> float:
        step, quality = (chord.root - tonic) % 12, chord.quality
        if quality.suffix == "m7b5":
            return _HALF_DIMINISHED.get(step, 0.0)
        if quality.suffix == "sus4":
            return float({(step + i) % 12 for i in quality.intervals} <= _MAJOR_SCALE)
        if quality.suffix == "add9":
            # On the fourth degree the ninth is the fifth of the key and rings on;
            # elsewhere it is more often a melody note passing by.
            return float(step == 5)
        if (step, quality.minor) in _DIATONIC:
            own = quality.added is None or (step + quality.added) % 12 in _MAJOR_SCALE
            return 1.0 if own else config.foreign_seventh
        return config.borrowed if (step, quality.minor) in _BORROWED else 0.0

    return config.key_weight * np.array([fit(chord) for chord in CHORDS])


def _decode(
    emissions: Array, bonus: Array, metre: int, config: RecognizerConfig
) -> tuple[float, NDArray[np.int64], NDArray[np.int64], int]:
    """Best score, chord and place in the bar of every beat, and the key that explains them.

    `bonus` is keys × chords; the state is chord × place in the bar.
    """
    count, chords = emissions.shape
    keys = len(bonus)
    change = np.full(metre, config.change_elsewhere)
    change[0] = config.change_downbeat
    if metre == 4:
        change[2] = config.change_middle
    # From place (row) to place (column): the next one is free.
    step = np.full((metre, metre), -config.irregular_bar)
    step[np.arange(metre), (np.arange(metre) + 1) % metre] = 0.0

    score = np.repeat((emissions[0] + bonus)[:, None, :], metre, axis=1)
    stayed_from = np.zeros((count, keys, metre, chords), dtype=np.int8)
    changed = np.zeros((count, keys, metre, chords), dtype=bool)
    moved_from = np.zeros((count, keys, metre), dtype=np.int8)
    moved_chord = np.zeros((count, keys, metre), dtype=np.int16)
    for t in range(1, count):
        options = score[:, :, None, :] + step[None, :, :, None]
        source = options.argmax(axis=1)
        stay = options.max(axis=1)
        moves = score.max(axis=2)[:, :, None] + step
        origin = moves.argmax(axis=1)
        move = (moves.max(axis=1) - change)[:, :, None]
        stayed_from[t], moved_from[t] = source, origin
        moved_chord[t] = np.take_along_axis(score.argmax(axis=2), origin, axis=1)
        changed[t] = move > stay
        score = np.maximum(stay, move) + emissions[t] + bonus[:, None, :]

    best = float(score.max())
    key, place, chord = (int(i) for i in np.unravel_index(int(score.argmax()), score.shape))
    path = np.zeros(count, dtype=np.int64)
    places = np.zeros(count, dtype=np.int64)
    for t in range(count - 1, -1, -1):
        path[t], places[t] = chord, place
        if changed[t, key, place, chord]:
            chord, place = int(moved_chord[t, key, place]), int(moved_from[t, key, place])
        else:
            place = int(stayed_from[t, key, place, chord])
    return best, path, places, key


def _best_path(
    emissions: Array, config: RecognizerConfig
) -> tuple[NDArray[np.int64], NDArray[np.int64], int, int]:
    """Chord and place in the bar per beat, major tonic and beats per bar."""
    bonus = np.array([_key_bonus(tonic, config) for tonic in range(12)])
    four, three = (_decode(emissions, bonus, metre, config) for metre in (4, 3))
    triple = three[0] > four[0] * (1 + config.triple_margin)
    _, path, places, tonic = three if triple else four
    return path, places, tonic, 3 if triple else 4


def _share_repeats(notes: Array, chroma: Array, config: RecognizerConfig) -> Array:
    """Average every beat with the same beat of passages that repeat around it.

    The accompaniment of a verse returns while melody and noise differ.
    `chroma` (beats × features, unit rows) is only used to find the repeats.
    """
    count, reach = len(notes), config.repeat_reach
    window = np.ones(2 * reach + 1)
    alike = chroma @ chroma.T
    around = np.full((count, count), -1.0)
    for lag in range(2 * reach, count - 2 * reach):
        along = np.diagonal(alike, lag)
        mean = np.convolve(along, window, "same") / np.convolve(np.ones(len(along)), window, "same")
        here = np.arange(len(along))
        around[here, here + lag] = around[here + lag, here] = mean
    shared = notes.copy()
    for beat in range(count):
        repeats: list[int] = []
        for other in np.argsort(-around[beat])[: config.repeat_count]:
            if around[beat, other] > config.repeat_similarity and all(
                abs(int(other) - r) > 4 for r in repeats
            ):
                repeats.append(int(other))
        if repeats:
            total = notes[beat] + config.repeat_weight * notes[repeats].sum(axis=0)
            shared[beat] = total / (1 + config.repeat_weight * len(repeats))
    return shared


def _name_key(tonic: int, path: NDArray[np.int64], silent: NDArray[np.bool_]) -> Key:
    """The major key or its relative minor, whichever tonic and dominant sound longer."""
    share = np.zeros((2, 12))
    for index in path[~silent]:
        share[int(CHORDS[index].quality.minor), CHORDS[index].root] += 1
    relative, dominant = (tonic + 9) % 12, (tonic + 4) % 12
    major = share[0, tonic] + 0.5 * share[0, (tonic + 7) % 12]
    minor = share[1, relative] + 0.5 * (share[0, dominant] + share[1, dominant])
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


def symbol(chord: Chord, key: Key, bass_line: bool = True) -> str:
    """The chord as written in the key; a bass note only where there is a bass line."""
    name = spell(chord.root, key) + chord.quality.suffix
    return f"{name}/{spell(chord.bass, key)}" if chord.inverted and bass_line else name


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

    def per_beat(values: Array) -> Array:
        return np.array([values[a:b].mean(axis=0) for a, b in zip(edges, edges[1:])])

    def unit(values: Array) -> Array:
        return values / (np.linalg.norm(values, axis=1, keepdims=True) + 1e-9)

    def chroma(values: Array, centre: float, width: float) -> Array:
        return (values * np.exp(-0.5 * ((midi - centre) / width) ** 2)) @ fold

    def centred(values: Array) -> Array:
        return unit(values - values.mean(axis=1, keepdims=True))

    silent = np.asarray(per_beat(loudness) < config.silence_db)
    if silent.all():
        return Analysis([ChordSegment(0.0, duration, NO_CHORD)], [], None, 4, None)
    played = per_beat(notes)
    low_share = played[:, midi <= 52].sum(axis=1) / (played.sum(axis=1) + 1e-9)
    # Treble and bass count equally when looking for repeats.
    looks = np.hstack([centred(unit(chroma(played, 60, 12))), unit(chroma(played, 40, 6))])
    played = _share_repeats(played, looks / np.sqrt(2), config)
    treble_templates, bass_templates, costs = _templates(config)
    # Compressed: one loud melody note must not outweigh the chord.
    treble = centred(chroma(played, 60, 12) ** 0.75)
    emissions = treble @ treble_templates.T - costs
    # The bass guitar decides; without one, the lowest notes of the guitar take over.
    low = chroma(played, 38, 5) + 0.05 * chroma(played, 50, 6)
    emissions += config.bass_weight * (unit(low) @ bass_templates.T)
    emissions[silent] = 0.0
    path, places, tonic, metre = _best_path(emissions, config)
    key = _name_key(tonic, path, silent)

    # The first beat also covers what comes before it.
    times = np.append(beats * frame, duration)
    times[0] = 0.0
    times = np.minimum(times, duration)

    labels: list[str] = []
    start = 0
    for t in range(1, len(path) + 1):
        if t < len(path) and path[t] == path[start] and silent[t] == silent[start]:
            continue
        bass_line = bool(low_share[start:t].mean() >= config.slash_low_share)
        name = NO_CHORD if silent[start] else symbol(CHORDS[path[start]], key, bass_line)
        labels += [name] * (t - start)
        start = t

    segments: list[ChordSegment] = []
    for i, label in enumerate(labels):
        if segments and segments[-1].label == label:
            segments[-1] = ChordSegment(segments[-1].start, float(times[i + 1]), label)
        else:
            segments.append(ChordSegment(float(times[i]), float(times[i + 1]), label))
    return Analysis(segments, _bars(labels, times, places), key.name, metre, bpm)


def _bars(labels: Sequence[str], times: Array, places: NDArray[np.int64]) -> list[Bar]:
    edges = [0, *(i for i in range(1, len(labels)) if places[i] == 0), len(labels)]
    bars: list[Bar] = []
    for first, last in zip(edges, edges[1:]):
        chords: list[str] = []
        starts: list[float] = []
        for i in range(first, last):
            if labels[i] != NO_CHORD and (not chords or chords[-1] != labels[i]):
                chords.append(labels[i])
                starts.append(float(times[i]))
        bars.append(Bar(float(times[first]), float(times[last]), tuple(chords), tuple(starts)))
    return bars


def recognize(
    samples: Samples, rate: int, config: RecognizerConfig = RecognizerConfig()
) -> list[ChordSegment]:
    """Chord segments covering the whole signal."""
    return analyze(samples, rate, config).segments
