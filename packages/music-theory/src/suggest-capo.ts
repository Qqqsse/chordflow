import { transposeChartDisplay, type ChartLike } from './chart-display';

/*
 * Which capo makes a chart easiest to finger (display only; the chart keeps
 * its concert chords). A simple, explainable rule: open shapes are free, F is
 * a small barre, every other shape needs a full barre, and a higher capo has
 * to earn its place.
 */

const OPEN_SHAPES = new Set(['C', 'D', 'E', 'G', 'A', 'Am', 'Dm', 'Em']);
const SMALL_BARRE = 0.5;
const FULL_BARRE = 1;
const SLASH = 0.15;
/** Playing without a capo is preferred unless one clearly helps. */
const USING_CAPO = 0.1;
const PER_FRET = 0.03;

/** Frets above this leave little neck; the reader can still choose them. */
export const SUGGESTED_CAPO_MAX = 5;

function shapeCost(shape: string): number {
  const [chord = shape, bass] = shape.split('/');
  // Sevenths, sus and add chords of an open shape are open shapes as well.
  const triad = /^[A-G][#b]?m?(?!aj)/.exec(chord)?.[0] ?? chord;
  const base = OPEN_SHAPES.has(triad) ? 0 : triad === 'F' ? SMALL_BARRE : FULL_BARRE;
  return base + (bass === undefined ? 0 : SLASH);
}

/** Suggested capo fret (0–5) for playing the chart at its original pitch. */
export function suggestCapo(chart: ChartLike): number {
  let best = { fret: 0, cost: Number.POSITIVE_INFINITY };
  for (let fret = 0; fret <= SUGGESTED_CAPO_MAX; fret += 1) {
    const { chords } = transposeChartDisplay(chart, {
      transposeSemitones: 0,
      capoFret: fret,
      show: 'shape',
      notation: 'letters',
    });
    const shapes = Object.values(chords).flatMap((c) => (c.shape === undefined ? [] : [c.shape]));
    if (shapes.length === 0) return 0;
    const cost =
      shapes.reduce((sum, shape) => sum + shapeCost(shape), 0) / shapes.length +
      (fret === 0 ? 0 : USING_CAPO + fret * PER_FRET);
    if (cost < best.cost - 1e-9) best = { fret, cost };
  }
  return best.fret;
}
