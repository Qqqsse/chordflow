import { describe, expect, it } from 'vitest';
import { songTitle } from './song-title';

describe('songTitle', () => {
  it.each([
    [
      '測試歌手 [ 晨光小路 Morning ] Official Music Video | 影集《虛構》主題曲',
      '測試歌手 [ 晨光小路 Morning ]',
    ],
    ['測試歌手 - 晨光小路 (Official Video)', '測試歌手 - 晨光小路'],
    ['晨光小路【官方MV】', '晨光小路'],
    ['晨光小路 MV', '晨光小路'],
    ['晨光小路', '晨光小路'],
    ['Living Room', 'Living Room'],
  ])('%s → %s', (title, expected) => {
    expect(songTitle(title)).toBe(expected);
  });

  it('never returns an empty title', () => {
    expect(songTitle('Official Music Video')).toBe('Official Music Video');
  });
});
