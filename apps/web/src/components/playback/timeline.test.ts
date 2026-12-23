import { describe, expect, it } from 'vitest';
import { chordAt, clockNow } from './timeline';

const chords = [
  { id: 'a', startMs: 1000, endMs: 2000 },
  { id: 'b', startMs: 2000, endMs: 3000 },
  { id: 'c', startMs: 5000, endMs: 6000 },
];

describe('playback timeline', () => {
  it.each([
    [0, null],
    [1000, 'a'],
    [1999, 'a'],
    [2000, 'b'],
    [4000, null],
    [5500, 'c'],
    [6000, null],
  ])('%i ms → %s', (ms, expected) => {
    expect(chordAt(chords, ms)).toBe(expected);
  });

  it('has nothing to show without chords', () => {
    expect(chordAt([], 10)).toBeNull();
  });

  it('runs between reports only while playing, at the playback rate', () => {
    const clock = { timeMs: 1000, at: 500, rate: 0.5, playing: true };
    expect(clockNow(clock, 1500)).toBe(1500);
    expect(clockNow({ ...clock, playing: false }, 1500)).toBe(1000);
  });
});
