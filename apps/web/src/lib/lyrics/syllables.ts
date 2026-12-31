import { splitGraphemes, type TimedLyricLine } from '@chordflow/chart-schema';

const ONE_SYLLABLE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORD = /[\p{L}\p{N}'’]/u;

/** A place where singing may start: a CJK character or a whole word. */
export interface Syllables {
  offset: number;
  count: number;
}

export function syllables(text: string): Syllables[] {
  const found: Syllables[] = [];
  const graphemes = splitGraphemes(text);
  for (let i = 0; i < graphemes.length; i += 1) {
    const grapheme = graphemes[i] ?? '';
    if (ONE_SYLLABLE.test(grapheme)) {
      found.push({ offset: i, count: 1 });
    } else if (WORD.test(grapheme)) {
      const offset = i;
      let word = grapheme;
      while (WORD.test(graphemes[i + 1] ?? '') && !ONE_SYLLABLE.test(graphemes[i + 1] ?? '')) {
        i += 1;
        word += graphemes[i] ?? '';
      }
      found.push({ offset, count: Math.max(1, word.match(/[aeiouy]+/gi)?.length ?? 1) });
    }
  }
  return found;
}

export const syllableCount = (text: string): number =>
  Math.max(
    1,
    syllables(text).reduce((sum, s) => sum + s.count, 0),
  );

const DEFAULT_PACE_MS = 450;

/** Typical time per syllable, from the distance between line starts (pauses included). */
export function paceMs(lines: readonly TimedLyricLine[]): number {
  const paces = lines
    .flatMap((line, i) => {
      const next = line.endMs ?? lines[i + 1]?.startMs;
      return next === undefined || next <= line.startMs
        ? []
        : [(next - line.startMs) / syllableCount(line.text)];
    })
    .sort((a, b) => a - b);
  const median = paces[paces.length >> 1] ?? DEFAULT_PACE_MS;
  return Math.min(1500, Math.max(120, median));
}

/** A stated end is believed unless it is this many times later than the usual pace. */
const LONGEST_HOLD = 2.5;

/** The last syllable of a line is held: it takes this much longer, as a share of the line. */
export const HELD_SHARE = 0.25;

/** When each line is probably over: its own end, or its length at the usual pace. */
export function lineEnds(lines: readonly TimedLyricLine[], heldShare = 0): number[] {
  const pace = paceMs(lines);
  return lines.map((line, i) => {
    const usual = syllableCount(line.text) * pace;
    const end =
      line.endMs === undefined
        ? line.startMs + Math.round(usual * (1 + heldShare) * 0.9)
        : Math.min(line.endMs, line.startMs + Math.round(usual * LONGEST_HOLD));
    return Math.max(line.startMs, Math.min(end, lines[i + 1]?.startMs ?? Infinity));
  });
}
