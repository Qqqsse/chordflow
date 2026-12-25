import type { TimedLyricLine, VocalActivity } from '@chordflow/chart-schema';
import { lineEnds } from './syllables';

/*
 * Lyrics are timed against a release; a video of the song starts earlier or
 * later. The shift is where the lines best cover the moments that sound like
 * singing and where activity rises as lines begin.
 */

const EARLIEST_MS = -60_000;
const LATEST_MS = 150_000;
/** Places this close together count as one when looking for a rival. */
const SAME_PLACE_MS = 1500;
/**
 * How far (in percentiles) the best place must stand above any rival. With the
 * owner's two songs the right lyrics led by 13 and 21, the wrong ones by less than 1.
 */
const CONVINCING_LEAD = 6;
/** A few lines fit many places by chance. */
const ENOUGH_LINES = 8;

export interface Shift {
  shiftMs: number;
  convincing: boolean;
}

export function estimateShift(
  lines: readonly TimedLyricLine[],
  activity: VocalActivity | undefined,
): Shift {
  const none: Shift = { shiftMs: 0, convincing: false };
  if (activity === undefined || lines.length < ENOUGH_LINES) return none;
  const { stepMs, levels } = activity;
  const n = levels.length;
  const total = [0];
  for (const level of levels) total.push((total.at(-1) ?? 0) + level);
  const sum = (from: number, to: number) => (total[to] ?? 0) - (total[from] ?? 0);
  const steps = (ms: number) => Math.round(ms / stepMs);
  const mean = (from: number, to: number) => sum(from, to) / Math.max(1, to - from);
  const ends = lineEnds(lines);
  const sung = lines.map((line, i) => [steps(line.startMs), steps(ends[i] ?? 0)] as const);
  const expected = sung.reduce((length, [from, to]) => length + to - from, 0);
  const [skip, before, after] = [steps(100), steps(600), steps(700)];
  if (expected === 0) return none;

  const scores: { shift: number; score: number }[] = [];
  for (let shift = steps(EARLIEST_MS); shift <= steps(LATEST_MS); shift += 1) {
    let inside = 0;
    let covered = 0;
    let rise = 0;
    let rises = 0;
    for (const [from, to] of sung) {
      const a = Math.min(n, Math.max(0, from + shift));
      const b = Math.min(n, Math.max(0, to + shift));
      inside += sum(a, b);
      covered += b - a;
      const start = from + shift;
      if (start - before >= 0 && start + after <= n) {
        rise += mean(start + skip, start + after) - mean(start - before, start - skip);
        rises += 1;
      }
    }
    if (covered === 0 || covered >= n) continue;
    const contrast = inside / covered - (sum(0, n) - inside) / (n - covered);
    // Lines that fall outside the recording are evidence against a place.
    const kept = covered / expected;
    scores.push({ shift, score: kept * (contrast + (rises === 0 ? 0 : rise / rises)) });
  }
  const best = scores.reduce<(typeof scores)[number] | null>(
    (top, s) => (top === null || s.score > top.score ? s : top),
    null,
  );
  if (best === null) return none;
  const rival = Math.max(
    0,
    ...scores
      .filter((s) => Math.abs(s.shift - best.shift) > steps(SAME_PLACE_MS))
      .map((s) => s.score),
  );
  return best.score - rival >= CONVINCING_LEAD
    ? { shiftMs: best.shift * stepMs, convincing: true }
    : none;
}
