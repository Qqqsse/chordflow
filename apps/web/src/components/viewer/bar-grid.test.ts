import type { ChartDocument } from '@chordflow/chart-schema';
import { describe, expect, it } from 'vitest';
import fixture from '../../../../../fixtures/charts/demo-basic.chart.json';
import { GRID_EXTENSION, barStarts, groupBars, initialViewerState } from './bar-grid';

const base = fixture as unknown as ChartDocument;
const withGrid = (grid: unknown): ChartDocument =>
  ({ ...base, extensions: { [GRID_EXTENSION]: grid } }) as ChartDocument;

describe('bar grid', () => {
  it('reads bar starts and ignores anything else', () => {
    expect([...barStarts(withGrid({ version: 1, barStarts: ['a', 3, 'b'] }))]).toEqual(['a', 'b']);
    for (const grid of [null, 'x', [], { version: 2, barStarts: ['a'] }, { version: 1 }]) {
      expect(barStarts(withGrid(grid)).size).toBe(0);
    }
    expect(barStarts(base).size).toBe(0);
  });

  it('groups a line into bars', () => {
    expect(groupBars(['a', 'b', 'c', 'd'], new Set(['a', 'c', 'd']))).toEqual([
      ['a', 'b'],
      ['c'],
      ['d'],
    ]);
    // Edited lines may have lost their bar information.
    expect(groupBars(['x', 'y'], new Set(['a']))).toBeNull();
    expect(groupBars([], new Set(['a']))).toBeNull();
  });

  it('suggests a capo only for charts recognised from audio', () => {
    expect(initialViewerState(base).capoFret).toBe(0);
    const chart: ChartDocument = {
      ...withGrid({ version: 1, barStarts: [] }),
      concertKey: 'Bb',
      sections: [
        {
          id: 's',
          kind: 'other',
          lines: [
            {
              id: 'l',
              text: '',
              chords: ['Bb', 'F', 'Gm', 'Eb'].map((symbol, i) => ({
                id: `c${String(i)}`,
                symbol,
                anchor: null,
              })),
            },
          ],
        },
      ],
    };
    expect(initialViewerState(chart).capoFret).toBe(3);
  });
});
