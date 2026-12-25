import { describe, expect, it } from 'vitest';
import { ApiProblem } from '@/lib/api/handler';
import { fetchImport, fetchLyrics, headerText, importableVideoId } from './url-importer';

const VIDEO = 'abcdefghij1';
const importer = { url: 'http://importer.test', token: 'k'.repeat(32) };
const headers = {
  'x-content-sha256': 'a'.repeat(64),
  'x-source-provider': 'youtube',
  'x-source-id': VIDEO,
  'x-source-title': encodeURIComponent('晨光小路'),
  'x-source-artist': encodeURIComponent('測試歌手'),
};

const answer = (response: Response): typeof fetch => {
  return () => Promise.resolve(response);
};
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (error: unknown) => (error instanceof ApiProblem ? `${error.status} ${error.code}` : 'other'),
  );

describe('personal-mode importer client', () => {
  it.each([
    `https://www.youtube.com/watch?v=${VIDEO}`,
    `https://www.youtube.com/watch?v=${VIDEO}&list=PL123&index=2`,
    `https://youtu.be/${VIDEO}?si=share`,
    `https://music.youtube.com/watch?v=${VIDEO}`,
  ])('accepts one video: %s', (url) => {
    expect(importableVideoId(url)).toBe(VIDEO);
  });

  it.each([
    'https://www.youtube.com/playlist?list=PL123',
    'https://open.spotify.com/track/0123456789012345678901',
    `https://www.youtube.com.evil.example/watch?v=${VIDEO}`,
    'http://169.254.169.254/latest/meta-data',
    '晨光小路',
  ])('refuses %s', (url) => {
    expect(() => importableVideoId(url)).toThrow(ApiProblem);
  });

  it('sends only a canonical URL and the token, and reads the metadata', async () => {
    let sent: { url: unknown; init: RequestInit | undefined } | null = null;
    const audio = await fetchImport(importer, VIDEO, (url, init) => {
      sent = { url, init };
      return Promise.resolve(new Response('RIFF', { headers }));
    });
    expect(sent).toMatchObject({
      url: 'http://importer.test/v1/imports',
      init: {
        body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${VIDEO}` }),
        headers: { authorization: `Bearer ${importer.token}` },
        redirect: 'error',
      },
    });
    expect(audio).toMatchObject({
      title: '晨光小路',
      artist: '測試歌手',
      origin: { provider: 'youtube', videoId: VIDEO },
    });
  });

  it.each([
    [422, 'SOURCE_TOO_LONG', '422 SOURCE_TOO_LONG'],
    [422, 'SOURCE_UNAVAILABLE', '422 SOURCE_UNAVAILABLE'],
    [413, 'AUDIO_TOO_LARGE', '413 PAYLOAD_TOO_LARGE'],
    [401, 'UNAUTHORIZED', '503 SERVICE_UNAVAILABLE'],
    [502, 'DOWNLOAD_FAILED', '502 IMPORT_FAILED'],
    [500, 'SOMETHING_NEW', '502 IMPORT_FAILED'],
  ])('maps %i %s', async (status, code, expected) => {
    const reply = Response.json({ error: { code, message: 'x' } }, { status });
    expect(await codeOf(fetchImport(importer, VIDEO, answer(reply)))).toBe(expected);
  });

  it('refuses another video, a missing digest and an importer that is not running', async () => {
    const other = new Response('RIFF', { headers: { ...headers, 'x-source-id': 'zzzzzzzzzzz' } });
    expect(await codeOf(fetchImport(importer, VIDEO, answer(other)))).toBe('502 IMPORT_FAILED');
    const bare = new Response('RIFF', { headers: { ...headers, 'x-content-sha256': '' } });
    expect(await codeOf(fetchImport(importer, VIDEO, answer(bare)))).toBe('502 IMPORT_FAILED');
    const down = () => Promise.reject(new TypeError('fetch failed'));
    expect(await codeOf(fetchImport(importer, VIDEO, down))).toBe('503 SERVICE_UNAVAILABLE');
  });

  it('cleans titles for the chart contract', () => {
    expect(headerText(encodeURIComponent('Cafe\u0301\n Live\u0000'))).toBe('Café Live');
    expect(headerText('%E0%A4%A')).toBe('');
    const long = headerText(encodeURIComponent('🎸'.repeat(150)));
    expect(long).toBe('🎸'.repeat(100));
  });
});

describe('lyrics lookup', () => {
  const song = { title: '晨光小路', artist: null, durationSeconds: 200 };
  const found = {
    provider: 'lrclib',
    id: '7',
    title: '晨光小路',
    artist: '測試歌手',
    durationSeconds: 200,
    syncedLyrics: '[00:01.00]合成的一句',
    plainLyrics: null,
  };

  it('sends the song and nothing else', async () => {
    let sent: RequestInit | undefined;
    const lyrics = await fetchLyrics(importer, song, (_url, init) => {
      sent = init;
      return Promise.resolve(Response.json({ lyrics: found }));
    });
    expect(lyrics.syncedLyrics).toBe('[00:01.00]合成的一句');
    expect(sent?.body).toBe(JSON.stringify(song));
  });

  it.each([
    [404, { error: { code: 'LYRICS_NOT_FOUND' } }, '404 LYRICS_NOT_FOUND'],
    [404, { error: { code: 'NOT_FOUND' } }, '502 LYRICS_LOOKUP_FAILED'],
    [502, { error: { code: 'LYRICS_FAILED' } }, '502 LYRICS_LOOKUP_FAILED'],
    [200, { lyrics: { ...found, syncedLyrics: 7 } }, '502 LYRICS_LOOKUP_FAILED'],
    [200, null, '502 LYRICS_LOOKUP_FAILED'],
  ])('maps %i %j', async (status, body, code) => {
    const reply = answer(Response.json(body, { status }));
    expect(await codeOf(fetchLyrics(importer, song, reply))).toBe(code);
  });

  it('reports an importer that is not running', async () => {
    const down: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));
    expect(await codeOf(fetchLyrics(importer, song, down))).toBe('503 SERVICE_UNAVAILABLE');
  });
});
