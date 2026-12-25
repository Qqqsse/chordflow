import {
  RECORDING_SYNC_SCHEMA_VERSION,
  parseRecordingSync,
  type ChartDocument,
  type ChartLyricsData,
  type ChartLyricsRequest,
  type LyricsAlignment,
  type TimedLyricLine,
} from '@chordflow/chart-schema';
import { and, eq } from 'drizzle-orm';
import { ApiProblem } from '@/lib/api/handler';
import { estimateShift } from '@/lib/lyrics/align';
import { applyLyrics, lyricsLanguage } from '@/lib/lyrics/apply-lyrics';
import { cleanLyricText, parseLyrics } from '@/lib/lyrics/lrc';
import { LYRICS_EXTENSION, lyricsOrigin, type LyricsOrigin } from '@/lib/lyrics/origin';
import { chartLyricLines, shiftLines } from '@/lib/lyrics/shift';
import { createRevision, publishRevision } from '../catalog/editor';
import { toApiProblem } from '../catalog/editor-errors';
import { createPgCatalog } from '../catalog/pg-repository';
import { findChartTiming, toPlayback, type ChartTiming } from '../catalog/timing';
import type { Database } from '../db/client';
import * as t from '../db/schema';
import type { UploadConfig } from '../uploads/config';
import { fetchLyrics } from '../uploads/url-importer';

/*
 * Lyrics of personal charts (ADR-007, docs/lyrics.md). Only charts made from a
 * personal import can have them: the database keeps those private for good.
 * Every change is a new revision with its own timing, published at once like
 * the import itself (ADR-006). Lyrics are never logged.
 */

interface PersonalChart {
  chart: ChartDocument;
  timing: ChartTiming;
}

async function loadPersonalChart(db: Database, arrangementId: string): Promise<PersonalChart> {
  const [row] = await db
    .select({ personalOnly: t.arrangements.personalOnly })
    .from(t.arrangements)
    .where(eq(t.arrangements.id, arrangementId));
  const revision =
    row === undefined ? null : await createPgCatalog(db).getPublishedRevision(arrangementId);
  if (row === undefined || revision === null) {
    throw new ApiProblem(404, 'ARRANGEMENT_NOT_FOUND', 'Arrangement was not found');
  }
  const timing = row.personalOnly ? await findChartTiming(db, revision.document) : null;
  if (timing === null) {
    throw new ApiProblem(
      422,
      'LYRICS_NOT_SUPPORTED',
      'Only charts made from a personal import, with chord times, can have lyrics',
    );
  }
  return { chart: revision.document, timing };
}

async function saveLyrics(
  db: Database,
  userId: string,
  { chart, timing }: PersonalChart,
  lines: readonly TimedLyricLine[],
  origin: LyricsOrigin | null,
): Promise<string> {
  const playback = toPlayback(chart, timing);
  const durationMs = timing.sync.recordingDurationMs;
  const { sections, lyrics } = applyLyrics(
    chart,
    playback?.chords ?? [],
    shiftLines(lines, 0, durationMs),
    timing.sync.vocalActivity,
  );
  const { [LYRICS_EXTENSION]: _previous, ...extensions } = chart.extensions ?? {};
  const { schemaVersion: _v, revision: _r, chartRevisionId, arrangementId, ...content } = chart;
  return db
    .transaction(async (tx) => {
      const created = await createRevision(tx, {
        arrangementId,
        document: {
          ...content,
          sections,
          language: lyricsLanguage(lines, chart.language),
          extensions:
            origin === null ? extensions : { ...extensions, [LYRICS_EXTENSION]: { ...origin } },
        },
        origin: 'human',
        parentRevisionId: chartRevisionId,
        createdBy: userId,
      });
      // Written against what was read: a change made meanwhile must not be lost.
      const [current] = await tx
        .select({ id: t.arrangements.id })
        .from(t.arrangements)
        .where(
          and(
            eq(t.arrangements.id, arrangementId),
            eq(t.arrangements.publishedRevisionId, chartRevisionId),
          ),
        );
      if (current === undefined) {
        throw new ApiProblem(409, 'REVISION_CONFLICT', 'The chart changed meanwhile');
      }
      const { sync } = timing;
      const document = parseRecordingSync(
        {
          ...sync,
          schemaVersion: RECORDING_SYNC_SCHEMA_VERSION,
          chartRevisionId: created.id,
          offsetMs: 0,
          alignedChords: sync.alignedChords
            .filter((c) => playback?.chords.some((p) => p.id === c.chordOccurrenceId))
            .map((c) => ({
              ...c,
              startMs: c.startMs + sync.offsetMs,
              endMs: c.endMs + sync.offsetMs,
            })),
          alignedLyrics: lyrics.map((l) => ({
            lineId: l.id,
            fromGrapheme: 0,
            toGrapheme: l.length,
            startMs: l.startMs,
            // The end of the last line is estimated and may lie past the recording.
            endMs: Math.min(l.endMs, durationMs ?? l.endMs),
            status: 'uncertain',
          })),
        },
        {
          chart: {
            ...chart,
            sections,
            chartRevisionId: created.id,
            revision: created.revision,
          },
        },
      );
      await tx
        .insert(t.recordingSyncs)
        .values({ recordingId: sync.recordingId, chartRevisionId: created.id, document });
      await publishRevision(tx, arrangementId, created.id, userId);
      return created.id;
    })
    .catch((error: unknown) => {
      if (error instanceof ApiProblem) throw error;
      return toApiProblem(error);
    });
}

/** Lyrics timed against another release, placed where this recording is sung. */
function placeOnRecording(
  { timing }: PersonalChart,
  lines: readonly TimedLyricLine[],
): { lines: TimedLyricLine[]; alignment: LyricsAlignment } {
  const { sync } = timing;
  const { shiftMs, convincing } = estimateShift(lines, sync.vocalActivity);
  return {
    lines: shiftLines(lines, shiftMs, sync.recordingDurationMs),
    alignment: convincing ? 'estimated' : 'uncertain',
  };
}

export async function updateChartLyrics(
  db: Database,
  userId: string,
  importer: UploadConfig['urlImporter'],
  arrangementId: string,
  request: ChartLyricsRequest,
  fetcher?: typeof fetch,
): Promise<ChartLyricsData> {
  const personal = await loadPersonalChart(db, arrangementId);
  const { chart, timing } = personal;
  const apply = async (
    lines: readonly TimedLyricLine[],
    origin: LyricsOrigin,
  ): Promise<ChartLyricsData> => ({
    status: 'applied',
    revisionId: await saveLyrics(db, userId, personal, lines, origin),
    alignment: origin.alignment,
  });

  switch (request.action) {
    case 'find': {
      if (importer === null) {
        throw new ApiProblem(503, 'SERVICE_UNAVAILABLE', 'No importer is configured');
      }
      const durationMs = timing.sync.recordingDurationMs;
      const found = await fetchLyrics(
        importer,
        {
          title: request.title ?? timing.importTitle,
          artist: request.title === undefined ? timing.importArtist : (request.artist ?? null),
          durationSeconds: durationMs === undefined ? null : durationMs / 1000,
        },
        fetcher,
      );
      const { timed, lines } = parseLyrics(found.syncedLyrics ?? found.plainLyrics ?? '');
      if (timed === null) {
        if (lines.length === 0) {
          throw new ApiProblem(404, 'LYRICS_NOT_FOUND', 'No matching lyrics were found');
        }
        return { status: 'untimed', lines };
      }
      const placed = placeOnRecording(personal, timed);
      return apply(placed.lines, {
        version: 1,
        source: found.provider,
        track: cleanLyricText(`${found.title} － ${found.artist}`),
        alignment: placed.alignment,
      });
    }
    case 'set': {
      const lines = request.lines
        .map((line) => ({ ...line, text: cleanLyricText(line.text) }))
        .filter((line) => line.text !== '');
      if (lines.length === 0) {
        throw new ApiProblem(422, 'VALIDATION_FAILED', 'The lyrics have no text');
      }
      const placed =
        request.timebase === 'recording'
          ? { lines, alignment: 'manual' as const }
          : placeOnRecording(personal, lines);
      return apply(placed.lines, {
        version: 1,
        source: 'pasted',
        track: null,
        alignment: placed.alignment,
      });
    }
    case 'shift': {
      const lines = chartLyricLines(chart, toPlayback(chart, timing)?.lyrics ?? []);
      if (lines.length === 0) {
        throw new ApiProblem(422, 'VALIDATION_FAILED', 'The chart has no timed lyrics');
      }
      const origin = lyricsOrigin(chart);
      return apply(shiftLines(lines, request.shiftMs, timing.sync.recordingDurationMs), {
        version: 1,
        source: origin?.source ?? 'pasted',
        track: origin?.track ?? null,
        alignment: 'manual',
      });
    }
    case 'remove':
      return {
        status: 'removed',
        revisionId: await saveLyrics(db, userId, personal, [], null),
      };
  }
}
