import { GenerationJobCreateRequestSchema } from '@chordflow/chart-schema';
import { describe, expect, it } from 'vitest';
import { audioDraftRequest, canDraftFrom } from './audio-draft';

describe('chord drafts from audio', () => {
  it('asks for a private baseline draft that claims no rights', () => {
    const request = audioDraftRequest(
      { title: '晨光小路', artist: null, sourceReferenceId: 'src_0123456789abcdef' },
      'audio_0123456789abcdef',
    );
    expect(GenerationJobCreateRequestSchema.parse(request)).toEqual(request);
    expect(request.options.processor).toBe('baseline');
    expect(request.target.visibility).toBe('private');
    expect(request.target.rights).toMatchObject({ lyrics: 'unknown', chart: 'unknown' });
  });

  it('offers drafts only for stored WAV audio', () => {
    expect(canDraftFrom({ status: 'active', format: 'wav' })).toBe(true);
    expect(canDraftFrom({ status: 'active', format: 'mp3' })).toBe(false);
    expect(canDraftFrom({ status: 'withdrawn', format: 'wav' })).toBe(false);
  });
});
