import type { AudioImportOrigin } from '@chordflow/chart-schema';
import { z } from 'zod';
import { ApiProblem } from '@/lib/api/handler';
import { parseSourceUrl } from '../source-url';
import type { UploadConfig } from './config';

/*
 * Client for the owner's private URL importer (ADR-004 personal mode, interface
 * v1 in docs/personal-url-import.md). This repository contains no downloader:
 * the importer is a separate service that only exists when the owner runs it.
 * The submitted URL is never fetched from here; only its validated video id is
 * passed on, and neither is logged.
 */

/** Downloading and converting 15 minutes of audio; undici itself gives up at 5 minutes. */
const IMPORT_TIMEOUT_MS = 290_000;
const MAX_TEXT = 200;

export interface ImportedAudio {
  body: ReadableStream<Uint8Array>;
  sha256: string;
  origin: AudioImportOrigin;
  title: string;
  artist: string | null;
}

const failed = (message: string) => new ApiProblem(502, 'IMPORT_FAILED', message);

/** The video id, when the URL is one YouTube video. */
export function importableVideoId(url: string): string {
  const parsed = parseSourceUrl(url);
  if (parsed.kind !== 'source' || parsed.platform !== 'youtube') {
    throw new ApiProblem(422, 'URL_NOT_SUPPORTED', 'Only a single YouTube video can be imported');
  }
  return parsed.platformSourceId;
}

/** Decodes a percent-encoded header into NFC text without control characters, at most 200 long. */
export function headerText(value: string | null): string {
  let text: string;
  try {
    text = decodeURIComponent(value ?? '');
  } catch {
    return '';
  }
  const clean = text
    .normalize('NFC')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  let out = '';
  for (const char of clean) {
    if (out.length + char.length > MAX_TEXT) break;
    out += char;
  }
  return out.trim();
}

function importerProblem(code: unknown): ApiProblem {
  switch (code) {
    case 'URL_NOT_SUPPORTED':
      return new ApiProblem(422, 'URL_NOT_SUPPORTED', 'The importer does not support this URL');
    case 'SOURCE_TOO_LONG':
      return new ApiProblem(422, 'SOURCE_TOO_LONG', 'The video is longer than the limit');
    case 'SOURCE_UNAVAILABLE':
      return new ApiProblem(422, 'SOURCE_UNAVAILABLE', 'The video is private, live or blocked');
    case 'AUDIO_TOO_LARGE':
      return new ApiProblem(413, 'PAYLOAD_TOO_LARGE', 'The converted audio is too large');
    case 'UNAUTHORIZED':
      return new ApiProblem(503, 'SERVICE_UNAVAILABLE', 'The importer refused the shared token');
    default:
      return failed('The importer could not download this video');
  }
}

export async function fetchImport(
  importer: NonNullable<UploadConfig['urlImporter']>,
  videoId: string,
  fetcher: typeof fetch = fetch,
): Promise<ImportedAudio> {
  const response = await fetcher(`${importer.url}/v1/imports`, {
    method: 'POST',
    headers: { authorization: `Bearer ${importer.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${videoId}` }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw failed('The import took too long');
    }
    throw new ApiProblem(503, 'SERVICE_UNAVAILABLE', 'The importer is not running');
  });
  if (!response.ok) {
    const reply = (await response.json().catch(() => null)) as {
      error?: { code?: unknown };
    } | null;
    throw importerProblem(reply?.error?.code);
  }
  const sha256 = response.headers.get('x-content-sha256') ?? '';
  if (
    response.body === null ||
    !/^[0-9a-f]{64}$/.test(sha256) ||
    response.headers.get('x-source-provider') !== 'youtube' ||
    response.headers.get('x-source-id') !== videoId
  ) {
    await response.body?.cancel();
    throw failed('The importer sent an unexpected response');
  }
  const title = headerText(response.headers.get('x-source-title'));
  const artist = headerText(response.headers.get('x-source-artist'));
  return {
    body: response.body,
    sha256,
    origin: { provider: 'youtube', videoId },
    title: title === '' ? videoId : title,
    artist: artist === '' ? null : artist,
  };
}

/** The importer itself waits at most ten seconds for each of its few queries. */
const LYRICS_TIMEOUT_MS = 70_000;
const MAX_LYRICS_TEXT = 60_000;

const FoundLyricsSchema = z.object({
  lyrics: z.object({
    provider: z.literal('lrclib'),
    id: z.string().max(64),
    title: z.string().max(500),
    artist: z.string().max(500),
    syncedLyrics: z.string().max(MAX_LYRICS_TEXT).nullable(),
    plainLyrics: z.string().max(MAX_LYRICS_TEXT).nullable(),
  }),
});
export type FoundLyrics = z.infer<typeof FoundLyricsSchema>['lyrics'];

/** Interface v1.1 (ADR-007, docs/lyrics.md): lyrics by song and performer, nothing else is sent. */
export async function fetchLyrics(
  importer: NonNullable<UploadConfig['urlImporter']>,
  song: { title: string; artist: string | null; durationSeconds: number | null },
  fetcher: typeof fetch = fetch,
): Promise<FoundLyrics> {
  const response = await fetcher(`${importer.url}/v1/lyrics`, {
    method: 'POST',
    headers: { authorization: `Bearer ${importer.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(song),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(LYRICS_TIMEOUT_MS),
  }).catch(() => {
    throw new ApiProblem(503, 'SERVICE_UNAVAILABLE', 'The importer is not running');
  });
  const reply: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = (reply as { error?: { code?: unknown } } | null)?.error?.code;
    if (code === 'LYRICS_NOT_FOUND') {
      throw new ApiProblem(404, 'LYRICS_NOT_FOUND', 'No matching lyrics were found');
    }
    throw new ApiProblem(502, 'LYRICS_LOOKUP_FAILED', 'The lyrics lookup failed');
  }
  const parsed = FoundLyricsSchema.safeParse(reply);
  if (!parsed.success) {
    throw new ApiProblem(502, 'LYRICS_LOOKUP_FAILED', 'The importer sent an unexpected response');
  }
  return parsed.data.lyrics;
}
