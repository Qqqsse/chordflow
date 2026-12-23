import { describe, expect, it } from 'vitest';
import { YOUTUBE_EMBED_ORIGIN, embedUrl, parsePlayerMessage } from './youtube-embed';

describe('YouTube embed', () => {
  it('builds a privacy-enhanced embed address with the player API enabled', () => {
    const url = new URL(embedUrl('abcdefghij1', 'http://localhost:3000'));
    expect(url.origin).toBe(YOUTUBE_EMBED_ORIGIN);
    expect(url.pathname).toBe('/embed/abcdefghij1');
    expect(url.searchParams.get('enablejsapi')).toBe('1');
    expect(url.searchParams.get('origin')).toBe('http://localhost:3000');
  });

  it.each([
    [{ event: 'infoDelivery', info: { currentTime: 12.5 } }, { timeMs: 12_500 }],
    [
      { event: 'infoDelivery', info: { currentTime: 1, playerState: 1, playbackRate: 0.75 } },
      { timeMs: 1000, playing: true, rate: 0.75 },
    ],
    [{ event: 'onStateChange', info: 2 }, { playing: false }],
    [{ event: 'onError', info: 150 }, { errorCode: 150 }],
    [{ event: 'onReady' }, {}],
    [{ event: 'somethingElse' }, null],
  ])('reads %j', (message, expected) => {
    expect(parsePlayerMessage(JSON.stringify(message))).toEqual(expected);
  });

  it('ignores everything else', () => {
    for (const data of ['not json', 'null', '3', { event: 'onReady' }, undefined]) {
      expect(parsePlayerMessage(data)).toBeNull();
    }
  });
});
