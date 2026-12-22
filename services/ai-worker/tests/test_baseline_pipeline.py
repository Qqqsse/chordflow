"""Draft layout of the `baseline` processor."""

from __future__ import annotations

from chordflow_worker.baseline_pipeline import MAX_DRAFT_SECTIONS, layout
from chordflow_worker.chords import Bar


def bars(count: int) -> list[Bar]:
    return [Bar(i * 2.0, (i + 1) * 2.0, ("C",) if i % 2 == 0 else ("G", "Am")) for i in range(count)]


def test_layout_puts_four_bars_on_a_line_with_time_labels() -> None:
    sections, starts = layout(bars(37))
    assert [len(s.lines) for s in sections] == [4, 4, 2]
    assert [c.symbol for c in sections[0].lines[0].chords] == ["C", "G", "Am", "C", "G", "Am"]
    assert starts[:5] == ["ch_1_1_1", "ch_1_1_2", "ch_1_1_4", "ch_1_1_5", "ch_1_2_1"]
    assert len(starts) == 37
    assert [s.label for s in sections] == ["0:00–0:32", "0:32–1:04", "1:04–1:14"]
    ids = [i for s in sections for n in s.lines for i in (n.id, *(c.id for c in n.chords))]
    assert len(ids) == len(set(ids))


def test_silent_bars_are_left_out() -> None:
    sections, starts = layout([Bar(0, 2, ()), Bar(2, 4, ("F",)), Bar(4, 6, ())])
    assert [c.symbol for c in sections[0].lines[0].chords] == ["F"]
    assert sections[0].label == "0:02–0:04" and starts == ["ch_1_1_1"]
    assert layout([Bar(0, 2, ())]) == ([], [])


def test_very_long_audio_stays_within_the_section_limit() -> None:
    sections, starts = layout(bars(9_000))
    assert len(sections) <= MAX_DRAFT_SECTIONS
    assert len(starts) == 9_000
