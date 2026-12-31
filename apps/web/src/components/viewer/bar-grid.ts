import type { ChartDocument } from '@chordflow/chart-schema';
import { suggestCapo } from '@chordflow/music-theory';
import { DEFAULT_VIEWER_STATE, type ViewerState } from './viewer-state';

/** Written by the `baseline` processor: ids of the chords that begin a bar. */
export const GRID_EXTENSION = 'x-chordflow.grid';

export function barStarts(chart: ChartDocument): ReadonlySet<string> {
  const grid = chart.extensions?.[GRID_EXTENSION];
  if (typeof grid !== 'object' || grid === null || Array.isArray(grid)) return new Set();
  const starts = grid.barStarts;
  if (grid.version !== 1 || !Array.isArray(starts)) return new Set();
  return new Set(starts.filter((id): id is string => typeof id === 'string'));
}

/** Splits a chords-only line into bars; `null` when the line has no bar information. */
export function groupBars(
  chordIds: readonly string[],
  starts: ReadonlySet<string>,
): string[][] | null {
  if (!chordIds.some((id) => starts.has(id))) return null;
  const bars: string[][] = [];
  for (const id of chordIds) {
    const current = bars.at(-1);
    if (current === undefined || starts.has(id)) bars.push([id]);
    else current.push(id);
  }
  return bars;
}

/**
 * Charts recognised from audio hold concert chords nobody chose a capo for, so
 * they open with a suggested one. Charts written by people open as written.
 */
export function initialViewerState(chart: ChartDocument): ViewerState {
  return chart.extensions?.[GRID_EXTENSION] === undefined
    ? DEFAULT_VIEWER_STATE
    : { ...DEFAULT_VIEWER_STATE, capoFret: suggestCapo(chart) };
}
