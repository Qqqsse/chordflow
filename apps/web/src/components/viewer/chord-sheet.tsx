import type { ChartDocument, ChartSection } from '@chordflow/chart-schema';
import type { ChartDisplay } from '@chordflow/music-theory';
import { createContext, useContext, type ReactNode } from 'react';
import { sectionLabel } from '@/components/section-label';
import { barStarts, groupBars } from './bar-grid';
import { ChordLabel } from './chord-label';
import { layoutLine, type LineLayout, type LineUnit } from './line-layout';

const ActiveChord = createContext<string | null>(null);
const ActiveLine = createContext<string | null>(null);

/** Attributes of a chord's element; the one sounding in the video is marked. */
function useChordAttributes(id: string) {
  const active = useContext(ActiveChord) === id;
  return { 'data-chord-id': id, ...(active ? { 'aria-current': 'true' as const } : {}) };
}

function ChordOnly({ id, display }: { id: string; display: ChartDisplay }) {
  return (
    <span className="chord-only" {...useChordAttributes(id)}>
      <ChordLabel chord={display.chords[id]} />
    </span>
  );
}

function AnchoredChord({
  id,
  text,
  display,
  startsBar,
}: {
  id: string;
  text: string;
  display: ChartDisplay;
  startsBar: boolean;
}) {
  return (
    <span className={startsBar ? 'anchor bar-start' : 'anchor'} {...useChordAttributes(id)}>
      <ChordLabel chord={display.chords[id]} />
      <span className="lyric">{text === '' ? '\u00a0' : text}</span>
    </span>
  );
}

function Unit({
  unit,
  display,
  starts,
}: {
  unit: LineUnit;
  display: ChartDisplay;
  starts: ReadonlySet<string>;
}): ReactNode {
  switch (unit.kind) {
    case 'text':
      return <span className="lyric">{unit.text}</span>;
    case 'chord':
      return (
        <AnchoredChord
          id={unit.chordId}
          text={unit.text}
          display={display}
          startsBar={starts.has(unit.chordId)}
        />
      );
    case 'glue':
      return (
        <span className="glue">
          {unit.items.map((item) => (
            <Unit key={item.key} unit={item} display={display} starts={starts} />
          ))}
        </span>
      );
  }
}

function Line({
  layout,
  display,
  starts,
}: {
  layout: LineLayout;
  display: ChartDisplay;
  starts: ReadonlySet<string>;
}) {
  const sung = useContext(ActiveLine) === layout.lineId;
  if (layout.kind === 'blank') {
    return <div className="sheet-blank" data-line-id={layout.lineId} aria-hidden="true" />;
  }
  if (layout.kind === 'chords-only') {
    const bars = groupBars(layout.chordIds, starts);
    if (bars !== null) {
      return (
        <p className="sheet-line sheet-chords-only sheet-bars" data-line-id={layout.lineId}>
          {bars.map((bar) => (
            <span key={bar[0]} className="sheet-bar">
              {bar.map((id) => (
                <ChordOnly key={id} id={id} display={display} />
              ))}
            </span>
          ))}
        </p>
      );
    }
    return (
      <p className="sheet-line sheet-chords-only" data-line-id={layout.lineId}>
        {layout.chordIds.map((id) => (
          <ChordOnly key={id} id={id} display={display} />
        ))}
      </p>
    );
  }
  return (
    <p
      className="sheet-line"
      data-line-id={layout.lineId}
      {...(sung ? { 'data-sung': 'true' } : {})}
    >
      {layout.leadingChordIds.map((id) => (
        <AnchoredChord key={id} id={id} text="" display={display} startsBar={starts.has(id)} />
      ))}
      {layout.units.map((unit) => (
        <Unit key={unit.key} unit={unit} display={display} starts={starts} />
      ))}
    </p>
  );
}

function Section({
  section,
  display,
  starts,
}: {
  section: ChartSection;
  display: ChartDisplay;
  starts: ReadonlySet<string>;
}) {
  const label = sectionLabel(section);
  return (
    <section className="sheet-section" aria-label={label} data-section-id={section.id}>
      <h2 className="sheet-section-label">{label}</h2>
      {section.lines.map((line) => (
        <Line key={line.id} layout={layoutLine(line)} display={display} starts={starts} />
      ))}
    </section>
  );
}

/** Static chord sheet for a chart and a precomputed display view. */
export function ChordSheet({
  chart,
  display,
  fontSize,
  activeChordId = null,
  activeLineId = null,
}: {
  chart: ChartDocument;
  display: ChartDisplay;
  fontSize: number;
  /** The chord sounding in the video, if any. */
  activeChordId?: string | null;
  /** The lyric line being sung in the video, if any. */
  activeLineId?: string | null;
}) {
  const starts = barStarts(chart);
  return (
    <div
      className="chord-sheet"
      style={{ fontSize: `${fontSize}px` }}
      lang={chart.language}
      data-testid="chord-sheet"
    >
      <ActiveChord value={activeChordId}>
        <ActiveLine value={activeLineId}>
          {chart.sections.map((section) => (
            <Section key={section.id} section={section} display={display} starts={starts} />
          ))}
        </ActiveLine>
      </ActiveChord>
    </div>
  );
}
