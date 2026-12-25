import type { ChartDocument } from '@chordflow/chart-schema';
import type { ViewerPlayback } from '@/components/viewer/chart-viewer';
import { applyLyrics } from '@/lib/lyrics/apply-lyrics';
import { chartLyricLines, shiftLines } from '@/lib/lyrics/shift';

/** The chart as it would look with its lyrics moved; nothing is saved. */
export function previewShift(
  chart: ChartDocument,
  playback: ViewerPlayback,
  shiftMs: number,
): { chart: ChartDocument; playback: ViewerPlayback } {
  const lines = shiftLines(chartLyricLines(chart, playback.lyrics), shiftMs);
  const { sections, lyrics } = applyLyrics(chart, playback.chords, lines, playback.vocalActivity);
  return { chart: { ...chart, sections }, playback: { ...playback, lyrics } };
}
