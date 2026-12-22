import type {
  AudioUpload,
  GenerationJobCreateRequest,
  GenerationJobView,
  JobErrorCode,
} from '@chordflow/chart-schema';
import { postJson } from '@/lib/api/client';
import { songTitle } from '@/lib/song-title';

/** The `baseline` processor decodes WAV only (other formats need a decoder, later in M8). */
export const canDraftFrom = (upload: Pick<AudioUpload, 'status' | 'format'>) =>
  upload.status === 'active' && upload.format === 'wav';

/** A private chord draft from one upload. Rights stay `unknown`, so it cannot be shared as is. */
export function audioDraftRequest(
  upload: Pick<AudioUpload, 'title' | 'artist' | 'sourceReferenceId' | 'importedFrom'>,
  idempotencyKey: string,
): GenerationJobCreateRequest {
  // Older imports were stored under the full video title.
  const title = upload.importedFrom === null ? upload.title : songTitle(upload.title);
  return {
    idempotencyKey,
    input: { kind: 'source_reference', sourceReferenceId: upload.sourceReferenceId },
    options: { processor: 'baseline', llmReview: 'disabled' },
    target: {
      work: { title, titleAliases: [], language: null, artistName: upload.artist },
      name: 'AI 草稿（音訊分析）',
      variant: 'original',
      visibility: 'private',
      rights: {
        lyrics: 'unknown',
        chart: 'unknown',
        audio: 'unknown',
        attribution: null,
        notes: null,
      },
    },
  };
}

export type DraftOutcome =
  | { kind: 'open'; href: string }
  | { kind: 'failed'; code: JobErrorCode | null }
  | { kind: 'no_worker' }
  | { kind: 'working' };

/** What the person who asked for the chart should see next. */
export function draftOutcome(
  job: Pick<GenerationJobView, 'id' | 'status' | 'draft' | 'error'>,
): DraftOutcome {
  switch (job.status) {
    case 'completed':
      return {
        kind: 'open',
        href: job.draft === null ? `/admin/jobs/${job.id}` : `/charts/${job.draft.arrangementId}`,
      };
    case 'needs_review':
      return { kind: 'open', href: `/admin/jobs/${job.id}` };
    case 'failed':
    case 'cancelled':
    case 'not_available':
      return { kind: 'failed', code: job.error?.code ?? null };
    case 'waiting_for_worker':
      return { kind: 'no_worker' };
    case 'queued':
    case 'processing':
      return { kind: 'working' };
  }
}

export async function submitAudioDraft(upload: AudioUpload): Promise<string | null> {
  const key = `audio_${crypto.randomUUID().replaceAll('-', '')}`;
  const result = await postJson<{ job: { id: string } }>(
    '/api/v1/generation-jobs',
    audioDraftRequest(upload, key),
  );
  return result.data?.job.id ?? null;
}
