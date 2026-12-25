import { randomUUID } from 'node:crypto';
import {
  RECORDING_SYNC_SCHEMA_VERSION,
  listChordOccurrences,
  parseRecordingSync,
  type ChartDocument,
  type DraftTiming,
  type RecordingSync,
  type VocalActivity,
} from '@chordflow/chart-schema';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import * as t from '../db/schema';
import { audioUploads } from '../db/uploads-schema';

/*
 * Timing of a chart against the one recording it was analysed from (SPEC §4):
 * stored as a RecordingSync, never inside the chart document.
 */

export async function saveRecordingTiming(
  tx: Database,
  input: {
    workId: string;
    arrangementId: string;
    sourceId: string;
    chart: ChartDocument;
    timing: DraftTiming;
  },
): Promise<void> {
  const { chart, timing } = input;
  const recordingId = `rec_${randomUUID().replaceAll('-', '')}`;
  const document = parseRecordingSync(
    {
      schemaVersion: RECORDING_SYNC_SCHEMA_VERSION,
      recordingId,
      chartRevisionId: chart.chartRevisionId,
      timebase: timing.timebase,
      offsetMs: 0,
      recordingDurationMs: timing.recordingDurationMs,
      alignedChords: timing.alignedChords,
      alignedLyrics: [],
      unmatchedIntervals: [],
      ...(timing.vocalActivity === undefined ? {} : { vocalActivity: timing.vocalActivity }),
    },
    { chart },
  );
  await tx.insert(t.recordings).values({
    id: recordingId,
    workId: input.workId,
    title: null,
    kind: 'unknown',
    durationMs: timing.recordingDurationMs,
  });
  await tx.insert(t.recordingSources).values({ recordingId, sourceId: input.sourceId });
  await tx.insert(t.arrangementRecordings).values({
    arrangementId: input.arrangementId,
    recordingId,
    // The chart was made from this very audio, at its own pitch.
    provenance: 'exact_audio_match',
    recordedKey: chart.concertKey,
    transposeSemitones: 0,
  });
  await tx
    .insert(t.recordingSyncs)
    .values({ recordingId, chartRevisionId: chart.chartRevisionId, document });
}

interface Timed {
  id: string;
  startMs: number;
  endMs: number;
}

export interface ChartPlayback {
  /** YouTube video the audio was imported from; played with the official embedded player. */
  videoId: string;
  chords: Timed[];
  /** Lyric lines that have a time; empty for a chart without lyrics. */
  lyrics: Timed[];
  vocalActivity?: VocalActivity;
}

/** The stored timing of a personal import, with what was imported. */
export interface ChartTiming {
  sync: RecordingSync;
  videoId: string;
  importTitle: string;
  importArtist: string | null;
}

/**
 * The timing of a chart made from a personal import, or null. An edited revision
 * uses the timing of the revision it was derived from. Callers check that the
 * reader may see the chart.
 */
export async function findChartTiming(
  db: Database,
  chart: ChartDocument,
): Promise<ChartTiming | null> {
  const rows = await db
    .select({
      revisionId: t.recordingSyncs.chartRevisionId,
      sync: t.recordingSyncs.document,
      videoId: audioUploads.importSourceId,
      importTitle: audioUploads.title,
      importArtist: audioUploads.artist,
    })
    .from(t.arrangementRecordings)
    .innerJoin(
      t.recordingSyncs,
      eq(t.recordingSyncs.recordingId, t.arrangementRecordings.recordingId),
    )
    .innerJoin(
      t.recordingSources,
      eq(t.recordingSources.recordingId, t.arrangementRecordings.recordingId),
    )
    .innerJoin(audioUploads, eq(audioUploads.sourceId, t.recordingSources.sourceId))
    .where(
      and(
        eq(t.arrangementRecordings.arrangementId, chart.arrangementId),
        eq(audioUploads.importProvider, 'youtube'),
      ),
    );
  if (rows.length === 0) return null;
  const parents = new Map(
    (
      await db
        .select({ id: t.chartRevisions.id, parent: t.chartRevisions.parentRevisionId })
        .from(t.chartRevisions)
        .where(eq(t.chartRevisions.arrangementId, chart.arrangementId))
    ).map((r) => [r.id, r.parent]),
  );
  const seen = new Set<string>();
  let revision: string | null = chart.chartRevisionId;
  while (revision !== null && !seen.has(revision)) {
    seen.add(revision);
    const current: string = revision;
    const row = rows.find((r) => r.revisionId === current);
    if (row !== undefined && row.videoId !== null) {
      const { sync, videoId, importTitle, importArtist } = row;
      return { sync, videoId, importTitle, importArtist };
    }
    revision = parents.get(current) ?? null;
  }
  return null;
}

/** Times for what is still in the chart: an edit may have removed chords or lines. */
export function toPlayback(chart: ChartDocument, timing: ChartTiming): ChartPlayback | null {
  const { sync, videoId } = timing;
  const at = (id: string, span: { startMs: number; endMs: number }): Timed => ({
    id,
    startMs: span.startMs + sync.offsetMs,
    endMs: span.endMs + sync.offsetMs,
  });
  const chordIds = new Set(listChordOccurrences(chart).map(({ chord }) => chord.id));
  const lineIds = new Set(
    chart.sections.flatMap((s) => s.lines.filter((l) => l.text !== '').map((l) => l.id)),
  );
  const chords = sync.alignedChords
    .filter((c) => chordIds.has(c.chordOccurrenceId))
    .map((c) => at(c.chordOccurrenceId, c));
  const lyrics = sync.alignedLyrics
    .filter((l) => lineIds.has(l.lineId))
    .map((l) => at(l.lineId, l));
  if (chords.length === 0) return null;
  const { vocalActivity } = sync;
  return { videoId, chords, lyrics, ...(vocalActivity === undefined ? {} : { vocalActivity }) };
}

export async function getChartPlayback(
  db: Database,
  chart: ChartDocument,
): Promise<ChartPlayback | null> {
  const timing = await findChartTiming(db, chart);
  return timing === null ? null : toPlayback(chart, timing);
}
