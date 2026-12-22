import { describe, expect, it } from 'vitest';
import type { ChartLike } from './chart-display';
import { suggestCapo } from './suggest-capo';

const chart = (concertKey: string | null, symbols: string): ChartLike => ({
  concertKey,
  sections: [
    {
      lines: [
        {
          chords: symbols
            .split(' ')
            .filter((s) => s !== '')
            .map((symbol, i) => ({ id: `c${String(i)}`, symbol })),
        },
      ],
    },
  ],
});

describe('suggestCapo', () => {
  it.each([
    ['C', 'C G Am F', 0],
    ['C', 'C G F F Am F', 0],
    ['G', 'G D Em C', 0],
    ['Bb', 'Bb Dm Eb Ebm F Gm Cm Bb/D F/A', 3],
    ['Eb', 'Eb Bb Cm Ab', 3],
    ['F#', 'F# C# D#m B', 4],
    ['Fm', 'Fm Db Ab Eb', 1],
  ])('%s: %s → capo %i', (key, symbols, expected) => {
    expect(suggestCapo(chart(key, symbols))).toBe(expected);
  });

  it('counts sevenths of open shapes as open and works without a key', () => {
    expect(suggestCapo(chart(null, 'Cmaj7 Am7 D7 Gsus4'))).toBe(0);
  });

  it('has nothing to suggest without readable chords', () => {
    expect(suggestCapo(chart('C', ''))).toBe(0);
    expect(suggestCapo(chart('C', '???'))).toBe(0);
  });
});
