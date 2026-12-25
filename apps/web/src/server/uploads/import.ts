import type { AudioImportRequest, AudioUpload } from '@chordflow/chart-schema';
import { ApiProblem } from '@/lib/api/handler';
import { CURRENT_IMPORT_DECLARATION } from '@/lib/rights-declaration';
import { songTitle } from '@/lib/song-title';
import type { Database } from '../db/client';
import type { UploadConfig } from './config';
import {
  assertCurrentDeclaration,
  createUpload,
  requireUploadStore,
  type UploadUser,
} from './service';
import { fetchImport, importableVideoId } from './url-importer';

/**
 * Personal mode (ADR-004): imports one video as a private upload. Administrators
 * only, whatever AUDIO_UPLOAD_ROLES says, and only while an importer is configured.
 * Everything that can refuse does so before the importer is contacted.
 */
export async function importFromUrl(
  db: Database,
  user: UploadUser,
  config: UploadConfig,
  request: AudioImportRequest,
  fetcher?: typeof fetch,
): Promise<AudioUpload> {
  if (user.role !== 'admin') {
    throw new ApiProblem(403, 'FORBIDDEN', 'Only administrators can import from a URL');
  }
  if (config.urlImporter === null) {
    throw new ApiProblem(503, 'SERVICE_UNAVAILABLE', 'URL import is not configured');
  }
  await requireUploadStore(db, user, config);
  assertCurrentDeclaration(request.declarationVersion, CURRENT_IMPORT_DECLARATION);
  const videoId = importableVideoId(request.url);
  const audio = await fetchImport(config.urlImporter, videoId, fetcher);
  return createUpload(db, user, config, {
    body: audio.body,
    title: songTitle(audio.title),
    artist: audio.artist,
    declarationVersion: request.declarationVersion,
    imported: { origin: audio.origin, sha256: audio.sha256 },
  });
}
