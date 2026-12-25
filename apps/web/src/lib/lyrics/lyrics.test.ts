import { MAX_LYRIC_LINE_LENGTH, type ChartDocument } from '@chordflow/chart-schema';
import { describe, expect, it } from 'vitest';
import { estimateShift } from './align';
import { applyLyrics, lyricsLanguage, offsetAt } from './apply-lyrics';
import { parseLyrics } from './lrc';
import { lineEnds, syllables } from './syllables';

/* All lyrics here are invented for the tests. */

describe('parseLyrics', () => {
  it('reads times, repeats and pauses of LRC', () => {
    const { timed } = parseLyrics(
      '[ti:測試]\r\n[00:01.00]作詞：某人\n[00:10.50][01:10.5]晨光  走過\n[00:14.00]\n[00:12.00]<00:12.10>小 路',
    );
    expect(timed).toEqual([
      { startMs: 10_500, text: '晨光 走過' },
      { startMs: 12_000, endMs: 14_000, text: '小 路' },
      { startMs: 70_500, text: '晨光 走過' },
    ]);
  });

  it('keeps plain lines and never invents times', () => {
    expect(parseLyrics('第一句\n\n Second line \nLyrics: someone')).toEqual({
      timed: null,
      lines: ['第一句', 'Second line'],
    });
    expect(parseLyrics('').lines).toEqual([]);
  });

  it('limits the length of a line', () => {
    expect(parseLyrics('光'.repeat(500)).lines[0]).toHaveLength(MAX_LYRIC_LINE_LENGTH);
  });
});

describe('syllables', () => {
  it('counts characters in Chinese and vowels in words', () => {
    expect(syllables('晨光, paper 路')).toEqual([
      { offset: 0, count: 1 },
      { offset: 1, count: 1 },
      { offset: 4, count: 2 },
      { offset: 10, count: 1 },
    ]);
  });

  it('ends a line before a long pause', () => {
    const lines = [0, 2000, 4000, 20_000].map((startMs) => ({ startMs, text: '四個字呢' }));
    expect(lineEnds(lines)).toEqual([1800, 3800, 5800, 21_800]);
  });
});

/** Two verses with an instrumental break, as a release would time them. */
const SONG = [10, 14, 18, 22, 40, 44, 49, 53].map((s) => ({
  startMs: s * 1000,
  text: '一二三四五六',
}));

function activityOf(shiftMs: number, seconds = 90) {
  const levels = Array.from({ length: seconds * 10 }, (_, i) => 20 + ((i * 7) % 11));
  for (const { startMs } of SONG) {
    const from = (startMs + shiftMs) / 100;
    for (let i = from; i < from + 34; i += 1) if (i >= 0 && i < levels.length) levels[i] = 80;
  }
  return { stepMs: 100, levels };
}

describe('estimateShift', () => {
  it.each([0, 4400, -6000, 25_000])('finds a video that is %i ms off', (shiftMs) => {
    const found = estimateShift(SONG, activityOf(shiftMs));
    expect(found.convincing).toBe(true);
    expect(Math.abs(found.shiftMs - shiftMs)).toBeLessThanOrEqual(200);
  });

  it('says so when no place stands out', () => {
    const flat = { stepMs: 100, levels: Array.from({ length: 900 }, () => 50) };
    const none = { shiftMs: 0, convincing: false };
    expect(estimateShift(SONG, flat)).toEqual(none);
    expect(estimateShift(SONG, undefined)).toEqual(none);
    expect(estimateShift(SONG, { stepMs: 100, levels: [] })).toEqual(none);
    expect(estimateShift([], activityOf(0))).toEqual(none);
    // Two lines fit almost anywhere.
    expect(estimateShift(SONG.slice(0, 2), activityOf(4400))).toEqual(none);
  });
});

/** One chord per bar of two seconds, in rows of four. */
function chartOf(bars: number) {
  const ids = Array.from({ length: bars }, (_, i) => `ch_${String(i)}`);
  const chart = {
    language: 'und',
    sections: [
      {
        id: 'sec_1',
        kind: 'other',
        lines: [
          { id: 'line_1', text: '', chords: ids.map((id) => ({ id, symbol: 'C', anchor: null })) },
        ],
      },
    ],
    extensions: { 'x-chordflow.grid': { version: 1, barStarts: ids } },
  } as unknown as ChartDocument;
  const times = ids.map((id, i) => ({ id, startMs: i * 2000, endMs: (i + 1) * 2000 }));
  return { chart, times, ids };
}

const chordIds = (sections: ReturnType<typeof applyLyrics>['sections']) =>
  sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.id)));

describe('applyLyrics', () => {
  it('writes chords over the syllables and keeps instrumental bars apart', () => {
    const { chart, times, ids } = chartOf(20);
    const lines = [
      { startMs: 7700, endMs: 11_700, text: '一二三四' },
      { startMs: 12_000, endMs: 16_000, text: '五六七八' },
      { startMs: 30_000, endMs: 34_000, text: '九十' },
    ];
    const { sections, lyrics } = applyLyrics(chart, times, lines);
    expect(sections.map((s) => s.kind)).toEqual([
      'intro',
      'other',
      'instrumental',
      'other',
      'outro',
    ]);
    // Not one chord is lost, repeated or moved in time.
    expect(chordIds(sections)).toEqual(ids);
    const anchors = (section: number, line: number) =>
      sections[section]?.lines[line]?.chords.map((c) => [c.id, c.anchor?.graphemeOffset]);
    expect(anchors(1, 0)).toEqual([
      ['ch_4', 0],
      ['ch_5', 3],
    ]);
    expect(anchors(1, 1)).toEqual([
      ['ch_6', 0],
      ['ch_7', 2],
    ]);
    expect(sections[0]?.lines.map((l) => [l.text, l.chords.length])).toEqual([['', 4]]);
    expect(lyrics.map((l) => l.startMs)).toEqual([7700, 12_000, 30_000]);
  });

  it('puts a chord that comes just before a line on its first syllable', () => {
    const { chart, times } = chartOf(3);
    const { sections } = applyLyrics(chart, times, [
      { startMs: 0, endMs: 1500, text: '一二三' },
      { startMs: 2400, endMs: 3900, text: '四五六' },
    ]);
    expect(sections[0]?.lines[1]?.chords.map((c) => c.anchor?.graphemeOffset)).toEqual([0, 3]);
  });

  it('can be repeated: writing the same lines again changes nothing', () => {
    const { chart, times } = chartOf(20);
    const lines = [{ startMs: 7700, endMs: 11_700, text: '一二三四' }];
    const first = applyLyrics(chart, times, lines);
    expect(applyLyrics({ ...chart, sections: first.sections }, times, lines)).toEqual(first);
  });

  it('without lines gives back rows of four bars', () => {
    const { chart, times, ids } = chartOf(37);
    const { sections, lyrics } = applyLyrics(chart, times, []);
    expect(lyrics).toEqual([]);
    expect(chordIds(sections)).toEqual(ids);
    expect(sections.map((s) => s.label)).toEqual(['0:00–1:04', '1:04–1:14']);
    expect(sections[1]?.lines.map((l) => l.chords.length)).toEqual([4, 1]);
  });

  it('never splits a word', () => {
    expect(offsetAt('hello morning', 0, 4000, 700)).toBe(0);
    expect(offsetAt('hello morning', 0, 4000, 1600)).toBe(6);
    expect(offsetAt('hello morning', 0, 4000, 3900)).toBe(13);
    expect(offsetAt('…', 0, 4000, 1000)).toBe(0);
  });

  it('leaves time for the held end of a line and follows the singing', () => {
    const text = '一二三四五六七八';
    // Ten equal parts: eight syllables and the end that is held.
    expect([0, 1100, 2000, 3500].map((ms) => offsetAt(text, 0, 4000, ms))).toEqual([0, 3, 5, 8]);
    // Silence until half way: hardly anything is sung before it.
    const levels = Array.from({ length: 40 }, (_, i) => (i < 20 ? 0 : 90));
    const activity = { stepMs: 100, levels };
    expect([1000, 2000, 3000].map((ms) => offsetAt(text, 0, 4000, ms, activity))).toEqual([
      0, 1, 5,
    ]);
  });

  it('names the language only when the script tells', () => {
    expect(lyricsLanguage([{ text: '晨光' }], 'und')).toBe('zh');
    expect(lyricsLanguage([{ text: '朝の光' }], 'und')).toBe('ja');
    expect(lyricsLanguage([{ text: 'morning' }], 'und')).toBe('und');
  });
});
