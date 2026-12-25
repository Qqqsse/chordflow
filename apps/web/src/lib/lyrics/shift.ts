import type { ChartDocument, TimedLyricLine } from '@chordflow/chart-schema';
import type { TimedChord } from '@/components/playback/timeline';

/** Moves lines in time; what would start before the recording starts with it. */
export function shiftLines(
  lines: readonly TimedLyricLine[],
  shiftMs: number,
  durationMs = Infinity,
): TimedLyricLine[] {
  const move = (ms: number) => Math.min(durationMs, Math.max(0, ms + shiftMs));
  return lines.map((line) => ({
    text: line.text,
    startMs: move(line.startMs),
    ...(line.endMs === undefined ? {} : { endMs: move(line.endMs) }),
  }));
}

/** The timed lyric lines a chart already has. */
export function chartLyricLines(
  chart: ChartDocument,
  times: readonly TimedChord[],
): TimedLyricLine[] {
  const text = new Map(chart.sections.flatMap((s) => s.lines.map((l) => [l.id, l.text] as const)));
  return times.flatMap(({ id, startMs, endMs }) => {
    const words = text.get(id) ?? '';
    return words === '' ? [] : [{ startMs, endMs, text: words }];
  });
}
