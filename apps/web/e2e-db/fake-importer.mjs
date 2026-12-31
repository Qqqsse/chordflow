/**
 * Stand-in for the owner's private URL importer (docs/personal-url-import.md,
 * interface v1.1). It never touches the network: every "video" is the same
 * synthesized C–G–Am–F progression, and all lyrics are invented.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const RATE = 22_050;
const PORT = Number(process.env.FAKE_IMPORTER_PORT);
const TOKEN = process.env.URL_IMPORTER_TOKEN ?? '';
const UNAVAILABLE_ID = 'unavailable';

const CHORDS = [
  [60, 64, 67, 48],
  [67, 71, 74, 55],
  [69, 72, 76, 57],
  [65, 69, 72, 53],
];

function synthWav(secondsPerChord) {
  const perChord = RATE * secondsPerChord;
  const data = Buffer.alloc(CHORDS.length * perChord * 2);
  CHORDS.forEach((notes, c) => {
    const tones = notes.map((note) => (2 * Math.PI * 440 * 2 ** ((note - 69) / 12)) / RATE);
    for (let i = 0; i < perChord; i += 1) {
      let value = 0;
      for (const step of tones) value += Math.sin(step * i) + 0.5 * Math.sin(2 * step * i);
      data.writeInt16LE(Math.round(value * 2500), (c * perChord + i) * 2);
    }
  });
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const LYRICS = {
  合成測試歌曲: { synced: '[00:03.20]晨光走過小路\n[00:06.20]風把名字吹散' },
  沒有時間的歌: { plain: '慢慢數著第一句\n輕輕唱完第二句' },
};

const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

createServer((request, response) => {
  if (request.url === '/healthz') {
    json(response, 200, { status: 'ok', interfaceVersion: '1.1.0' });
    return;
  }
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      json(response, 401, { error: { code: 'UNAUTHORIZED', message: 'x' } });
      return;
    }
    if (request.url === '/v1/lyrics') {
      const { title } = JSON.parse(body);
      const found = LYRICS[title];
      if (found === undefined) {
        json(response, 404, { error: { code: 'LYRICS_NOT_FOUND', message: 'x' } });
        return;
      }
      json(response, 200, {
        lyrics: {
          provider: 'lrclib',
          id: '7',
          title,
          artist: '測試歌手',
          durationSeconds: 12,
          syncedLyrics: found.synced ?? null,
          plainLyrics: found.plain ?? null,
        },
      });
      return;
    }
    const id = new URL(JSON.parse(body).url).searchParams.get('v');
    if (id === UNAVAILABLE_ID) {
      json(response, 422, { error: { code: 'SOURCE_UNAVAILABLE', message: 'x' } });
      return;
    }
    const audio = synthWav(3);
    response.writeHead(200, {
      'content-type': 'audio/wav',
      'content-length': audio.length,
      'x-content-sha256': createHash('sha256').update(audio).digest('hex'),
      'x-source-provider': 'youtube',
      'x-source-id': id,
      'x-source-title': encodeURIComponent('合成測試歌曲'),
      'x-source-artist': encodeURIComponent('測試頻道'),
      'x-source-duration-seconds': '12.000',
    });
    response.end(audio);
  });
}).listen(PORT, '127.0.0.1');
