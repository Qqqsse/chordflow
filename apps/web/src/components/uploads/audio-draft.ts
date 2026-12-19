import type { AudioUpload, GenerationJobCreateRequest } from '@chordflow/chart-schema';
import { postJson } from '@/lib/api/client';

/** The `baseline` processor decodes WAV only (other formats need a decoder, later in M8). */
export const canDraftFrom = (upload: Pick<AudioUpload, 'status' | 'format'>) =>
  upload.status === 'active' && upload.format === 'wav';

/** A private chord draft from one upload. Rights stay `unknown`, so it cannot be shared as is. */
export function audioDraftRequest(
  upload: Pick<AudioUpload, 'title' | 'artist' | 'sourceReferenceId'>,
  idempotencyKey: string,
): GenerationJobCreateRequest {
  return {
    idempotencyKey,
    input: { kind: 'source_reference', sourceReferenceId: upload.sourceReferenceId },
    options: { processor: 'baseline', llmReview: 'disabled' },
    target: {
      work: { title: upload.title, titleAliases: [], language: null, artistName: upload.artist },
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

export async function submitAudioDraft(upload: AudioUpload): Promise<string | null> {
  const key = `audio_${crypto.randomUUID().replaceAll('-', '')}`;
  const result = await postJson<{ job: { id: string } }>(
    '/api/v1/generation-jobs',
    audioDraftRequest(upload, key),
  );
  return result.data?.job.id ?? null;
}
