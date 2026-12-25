import {
  MAX_LYRIC_LINES,
  MAX_LYRIC_LINE_LENGTH,
  splitGraphemes,
  type TimedLyricLine,
} from '@chordflow/chart-schema';

/*
 * Reads lyrics as text: LRC ("[01:23.45]words"), or plain lines without times.
 */

const TIME_TAG = /^\s*\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/;
const OTHER_TAG = /^\s*\[[a-z#]+:[^\]]*\]\s*$/i;
const WORD_TIME = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
/** Credits that lyrics sites put before the first line. */
const CREDIT =
  /^(?:作?[詞词]|作?曲|[編编]曲|[製制]作人?|[監监][製制]|演唱|歌手|lyrics?|lyricist|music|composer|arranger|producer|written by|composed by)\s*[:：]/i;

export interface ParsedLyrics {
  /** `null` when the text carries no times. */
  timed: TimedLyricLine[] | null;
  lines: string[];
}

export function cleanLyricText(text: string): string {
  const clean = text
    .replace(WORD_TIME, '')
    .normalize('NFC')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  if (clean.length <= MAX_LYRIC_LINE_LENGTH) return clean;
  let out = '';
  for (const grapheme of splitGraphemes(clean)) {
    if (out.length + grapheme.length > MAX_LYRIC_LINE_LENGTH) break;
    out += grapheme;
  }
  return out.trim();
}

function milliseconds(minutes: string, seconds: string): number {
  return Math.round((Number(minutes) * 60 + Number(seconds.replace(':', '.'))) * 1000);
}

export function parseLyrics(source: string): ParsedLyrics {
  const marks: { startMs: number; text: string }[] = [];
  const plain: string[] = [];
  for (const raw of source.split(/\r\n|\r|\n/)) {
    if (OTHER_TAG.test(raw)) continue;
    const times: number[] = [];
    let rest = raw;
    for (let tag = TIME_TAG.exec(rest); tag !== null; tag = TIME_TAG.exec(rest)) {
      times.push(milliseconds(tag[1] ?? '0', tag[2] ?? '0'));
      rest = rest.slice(tag[0].length);
    }
    const text = cleanLyricText(rest);
    if (CREDIT.test(text)) continue;
    if (text !== '') plain.push(text);
    // One line may be sung several times: "[00:10.00][01:10.00]words".
    for (const startMs of times) marks.push({ startMs, text });
  }
  marks.sort((a, b) => a.startMs - b.startMs);
  const timed: TimedLyricLine[] = [];
  for (const { startMs, text } of marks) {
    const previous = timed.at(-1);
    if (text !== '') timed.push({ startMs, text });
    // A time without words says when the singing stops.
    else if (previous !== undefined) previous.endMs ??= startMs;
  }
  return {
    timed: timed.length === 0 ? null : timed.slice(0, MAX_LYRIC_LINES),
    lines: plain.slice(0, MAX_LYRIC_LINES),
  };
}
