import {
  LyricsAlignmentSchema,
  type ChartDocument,
  type LyricsAlignment,
} from '@chordflow/chart-schema';

/** Where a chart's lyrics came from and how their times were found; kept with the revision. */
export const LYRICS_EXTENSION = 'x-chordflow.lyrics';

export interface LyricsOrigin {
  version: 1;
  source: 'lrclib' | 'pasted';
  /** The song as the lyrics site names it. */
  track: string | null;
  alignment: LyricsAlignment;
}

export function lyricsOrigin(chart: ChartDocument): LyricsOrigin | null {
  const value = chart.extensions?.[LYRICS_EXTENSION];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const alignment = LyricsAlignmentSchema.safeParse(value.alignment);
  if (value.version !== 1 || !alignment.success) return null;
  return {
    version: 1,
    source: value.source === 'lrclib' ? 'lrclib' : 'pasted',
    track: typeof value.track === 'string' ? value.track : null,
    alignment: alignment.data,
  };
}
