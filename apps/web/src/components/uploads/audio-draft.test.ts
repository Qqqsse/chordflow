import { GenerationJobCreateRequestSchema } from '@chordflow/chart-schema';
import { describe, expect, it } from 'vitest';
import { audioDraftRequest, canDraftFrom, draftOutcome } from './audio-draft';

describe('chord drafts from audio', () => {
  it('asks for a private baseline draft that claims no rights', () => {
    const request = audioDraftRequest(
      {
        title: '晨光小路 MV',
        artist: null,
        sourceReferenceId: 'src_0123456789abcdef',
        importedFrom: null,
      },
      'audio_0123456789abcdef',
    );
    expect(GenerationJobCreateRequestSchema.parse(request)).toEqual(request);
    expect(request.options.processor).toBe('baseline');
    expect(request.target.work).toMatchObject({ title: '晨光小路 MV' });
    expect(request.target.visibility).toBe('private');
    expect(request.target.rights).toMatchObject({ lyrics: 'unknown', chart: 'unknown' });
  });

  it('names charts of imported videos after the song', () => {
    const request = audioDraftRequest(
      {
        title: '晨光小路 (Official Video)',
        artist: null,
        sourceReferenceId: 'src_0123456789abcdef',
        importedFrom: { provider: 'youtube', videoId: 'abcdefghijk' },
      },
      'audio_0123456789abcdef',
    );
    expect(request.target.work).toMatchObject({ title: '晨光小路' });
  });

  it('opens finished charts directly and drafts of other uploads for review', () => {
    const job = { id: 'job_1', error: null, draft: { arrangementId: 'arr_1', revisionId: 'r1' } };
    expect(draftOutcome({ ...job, status: 'completed' })).toEqual({
      kind: 'open',
      href: '/charts/arr_1',
    });
    expect(draftOutcome({ ...job, status: 'needs_review' })).toEqual({
      kind: 'open',
      href: '/admin/jobs/job_1',
    });
    expect(draftOutcome({ ...job, draft: null, status: 'waiting_for_worker' }).kind).toBe(
      'no_worker',
    );
    expect(
      draftOutcome({
        ...job,
        draft: null,
        status: 'failed',
        error: { code: 'AUDIO_INVALID', message: '', retryable: false },
      }),
    ).toEqual({ kind: 'failed', code: 'AUDIO_INVALID' });
  });

  it('offers drafts only for stored WAV audio', () => {
    expect(canDraftFrom({ status: 'active', format: 'wav' })).toBe(true);
    expect(canDraftFrom({ status: 'active', format: 'mp3' })).toBe(false);
    expect(canDraftFrom({ status: 'withdrawn', format: 'wav' })).toBe(false);
  });
});
