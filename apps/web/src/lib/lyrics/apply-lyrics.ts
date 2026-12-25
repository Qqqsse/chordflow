import {
  countGraphemes,
  type ChartDocument,
  type ChartLine,
  type ChartSection,
  type ChordEvent,
  type SectionKind,
  type TimedLyricLine,
} from '@chordflow/chart-schema';
import { barStarts } from '@/components/viewer/bar-grid';
import type { TimedChord } from '@/components/playback/timeline';
import { lineEnds, syllables } from './syllables';

/*
 * Rebuilds the lines of a chart recognised from audio around timed lyrics.
 * Chords keep their ids, order and times; only where they are written changes.
 * A chord goes above the syllable probably sung at that moment. Stretches
 * without singing stay chords only, four bars to a line.
 */

const BARS_PER_LINE = 4;
const LINES_PER_SECTION = 8;
/** This many bars without singing are written as their own lines. */
const INSTRUMENTAL_BARS = 3;
const MAX_CHORDS_IN_ROW = 32;
const MIN_LINES_BEFORE_BREAK = 4;
/** A chord up to this long before a line belongs to its first syllable. */
const PICKUP_MS = 600;

export interface PlacedLine extends TimedChord {
  /** Graphemes in the line. */
  length: number;
}

export interface ChartWithLyrics {
  sections: ChartSection[];
  /** When each lyric line is sung; ids refer to `sections`. */
  lyrics: PlacedLine[];
}

interface Event extends TimedChord {
  chord: ChordEvent;
  startsBar: boolean;
}

function chordEvents(chart: ChartDocument, times: readonly TimedChord[]): Event[] {
  const byId = new Map(times.map((t) => [t.id, t]));
  const starts = barStarts(chart);
  let last = { startMs: 0, endMs: 0 };
  return chart.sections.flatMap((section) =>
    section.lines.flatMap((line) =>
      line.chords.map((chord) => {
        // A chord added by hand has no time of its own: it stays with the one before it.
        last = byId.get(chord.id) ?? { startMs: last.startMs, endMs: last.endMs };
        return {
          id: chord.id,
          startMs: last.startMs,
          endMs: last.endMs,
          chord,
          startsBar: starts.has(chord.id),
        };
      }),
    ),
  );
}

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Offset of the syllable whose start is closest to `ms`; the end of the text counts as one. */
export function offsetAt(text: string, startMs: number, endMs: number, ms: number): number {
  const places = syllables(text);
  const total = places.reduce((sum, s) => sum + s.count, 0);
  if (ms <= startMs || total === 0 || endMs <= startMs) return places[0]?.offset ?? 0;
  const target = ((ms - startMs) / (endMs - startMs)) * total;
  let best = { offset: countGraphemes(text), distance: Math.abs(total - target) };
  let sung = 0;
  for (const place of places) {
    const distance = Math.abs(sung - target);
    if (distance < best.distance) best = { offset: place.offset, distance };
    sung += place.count;
  }
  return best.offset;
}

function splitBars(events: readonly Event[]): Event[][] {
  const lines: Event[][] = [];
  let bars = 0;
  for (const event of events) {
    const current = lines.at(-1);
    if (event.startsBar) bars += 1;
    if (
      current === undefined ||
      (event.startsBar && bars > BARS_PER_LINE) ||
      current.length >= MAX_CHORDS_IN_ROW
    ) {
      lines.push([event]);
      bars = event.startsBar ? 1 : 0;
    } else {
      current.push(event);
    }
  }
  return lines;
}

export function applyLyrics(
  chart: ChartDocument,
  times: readonly TimedChord[],
  lines: readonly TimedLyricLine[],
): ChartWithLyrics {
  const events = chordEvents(chart, times);
  const sorted = [...lines].sort((a, b) => a.startMs - b.startMs);
  const ends = lineEnds(sorted);
  const endOf = (i: number) => ends[i] ?? -Infinity;
  const startOf = (i: number) => sorted[i]?.startMs ?? Infinity;

  // Chords of each line while it is sung, and those after it (index 0: before the first line).
  const during: Event[][] = sorted.map(() => []);
  const after: Event[][] = [[], ...sorted.map(() => [])];
  let line = -1;
  for (const event of events) {
    const belongsToNext = () =>
      startOf(line + 1) <= event.startMs ||
      (startOf(line + 1) - PICKUP_MS <= event.startMs && endOf(line) <= event.startMs);
    while (line + 1 < sorted.length && belongsToNext()) line += 1;
    if (line >= 0 && event.startMs < Math.max(endOf(line), startOf(line) + 1)) {
      during[line]?.push(event);
    } else {
      after[line + 1]?.push(event);
    }
  }

  const sections: ChartSection[] = [];
  const lyrics: PlacedLine[] = [];
  let nextLine = 1;
  const addSection = (kind: SectionKind, label: string | undefined, rows: ChartLine[]) => {
    const id = `lysec_${String(sections.length + 1)}`;
    sections.push({ id, kind, ...(label === undefined ? {} : { label }), lines: rows });
  };
  const chordLine = (row: readonly Event[]): ChartLine => ({
    id: `lyline_${String(nextLine++)}`,
    text: '',
    chords: row.map(({ chord }) => ({ ...chord, anchor: null })),
  });
  const range = (from: number, to: number) => `${clock(from)}–${clock(to)}`;

  const addInstrumental = (group: readonly Event[], kind: SectionKind | null) => {
    const rows = splitBars(group);
    for (let i = 0; i < rows.length; i += LINES_PER_SECTION) {
      const part = rows.slice(i, i + LINES_PER_SECTION);
      const label =
        kind === null
          ? range(part[0]?.[0]?.startMs ?? 0, part.at(-1)?.at(-1)?.endMs ?? 0)
          : undefined;
      addSection(kind ?? 'other', label, part.map(chordLine));
    }
  };

  let open: { rows: ChartLine[]; startMs: number; endMs: number } | null = null;
  const closeSection = () => {
    if (open !== null) addSection('other', range(open.startMs, open.endMs), open.rows);
    open = null;
  };

  const intro = after[0] ?? [];
  if (intro.length > 0) addInstrumental(intro, sorted.length === 0 ? null : 'intro');
  sorted.forEach(({ startMs, text }, i) => {
    const endMs = endOf(i);
    const rest = after[i + 1] ?? [];
    const apart = rest.filter((e) => e.startsBar).length >= INSTRUMENTAL_BARS;
    const length = countGraphemes(text);
    const id = `lyline_${String(nextLine++)}`;
    const row: ChartLine = {
      id,
      text,
      chords: [
        ...(during[i] ?? []).map(({ chord, startMs: at }) => ({
          ...chord,
          anchor: { graphemeOffset: offsetAt(text, startMs, endMs, at) },
        })),
        ...(apart ? [] : rest).map(({ chord }) => ({
          ...chord,
          anchor: { graphemeOffset: length },
        })),
      ],
    };
    lyrics.push({ id, startMs, endMs, length });
    if (open === null) open = { rows: [row], startMs, endMs };
    else {
      open.rows.push(row);
      open.endMs = endMs;
    }
    if (apart) {
      closeSection();
      addInstrumental(rest, i + 1 === sorted.length ? 'outro' : 'instrumental');
    } else if (
      open.rows.length >= MIN_LINES_BEFORE_BREAK &&
      rest.some((e) => e.startsBar) &&
      startOf(i + 1) - endMs >= PICKUP_MS * 3
    ) {
      closeSection();
    }
  });
  closeSection();
  return { sections, lyrics };
}

/** Han without kana is taken for Chinese; anything unclear keeps the chart's own tag. */
export function lyricsLanguage(lines: readonly { text: string }[], fallback: string): string {
  const text = lines.map((l) => l.text).join('');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  return fallback;
}
