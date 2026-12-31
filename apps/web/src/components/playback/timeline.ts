export interface TimedChord {
  id: string;
  startMs: number;
  endMs: number;
}

/** The chord sounding at `ms` (chords ordered by start), or null in a gap. */
export function chordAt(chords: readonly TimedChord[], ms: number): string | null {
  let low = 0;
  let high = chords.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((chords[middle]?.startMs ?? 0) <= ms) low = middle + 1;
    else high = middle;
  }
  const chord = chords[low - 1];
  return chord !== undefined && ms < chord.endMs ? chord.id : null;
}

export interface Clock {
  timeMs: number;
  /** `performance.now()` when `timeMs` was reported. */
  at: number;
  rate: number;
  playing: boolean;
}

/** Position between two reports of the player. */
export function clockNow(clock: Clock, now: number): number {
  return clock.playing ? clock.timeMs + (now - clock.at) * clock.rate : clock.timeMs;
}
