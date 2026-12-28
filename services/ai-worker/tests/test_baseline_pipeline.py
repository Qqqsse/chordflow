"""Draft layout of the `baseline` processor."""

from __future__ import annotations

from chordflow_worker.baseline_pipeline import MAX_DRAFT_SECTIONS, layout
from chordflow_worker.chords import Bar


def bars(count: int) -> list[Bar]:
    return [
        Bar(i * 2.0, (i + 1) * 2.0, ("C",), (i * 2.0,))
        if i % 2 == 0
        else Bar(i * 2.0, (i + 1) * 2.0, ("G", "Am"), (i * 2.0, i * 2.0 + 1))
        for i in range(count)
    ]


def test_layout_puts_four_bars_on_a_line_with_time_labels() -> None:
    result = layout(bars(37))
    sections, starts = result.sections, result.bar_starts
    assert [len(s.lines) for s in sections] == [4, 4, 2]
    assert [c.symbol for c in sections[0].lines[0].chords] == ["C", "G", "Am", "C", "G", "Am"]
    assert starts[:5] == ["ch_1_1_1", "ch_1_1_2", "ch_1_1_4", "ch_1_1_5", "ch_1_2_1"]
    assert len(starts) == 37
    assert [s.label for s in sections] == ["0:00–0:32", "0:32–1:04", "1:04–1:14"]
    ids = [i for s in sections for n in s.lines for i in (n.id, *(c.id for c in n.chords))]
    assert len(ids) == len(set(ids))


def test_every_chord_is_timed_until_the_next_change() -> None:
    result = layout(bars(3))
    assert [(c.chordOccurrenceId, c.startMs, c.endMs) for c in result.timing] == [
        ("ch_1_1_1", 0, 2000),
        ("ch_1_1_2", 2000, 3000),
        ("ch_1_1_3", 3000, 4000),
        ("ch_1_1_4", 4000, 6000),
    ]
    # Beat positions are estimates: no confidence is claimed.
    assert {c.status for c in result.timing} == {"uncertain"}


def test_silent_bars_are_left_out() -> None:
    result = layout([Bar(0, 2, (), ()), Bar(2, 4, ("F",), (2.5,)), Bar(4, 6, (), ())])
    assert [c.symbol for c in result.sections[0].lines[0].chords] == ["F"]
    assert result.sections[0].label == "0:02–0:04" and result.bar_starts == ["ch_1_1_1"]
    assert [(c.startMs, c.endMs) for c in result.timing] == [(2500, 4000)]
    empty = layout([Bar(0, 2, (), ())])
    assert (empty.sections, empty.bar_starts, empty.timing) == ([], [], [])


def test_a_chord_entering_just_before_a_bar_joins_it() -> None:
    late = Bar(0, 2, ("E",), (1.5,))
    result = layout([late, Bar(2, 4, ("E", "A"), (2, 3)), Bar(4, 6, ("A",), (4,))])
    assert [c.symbol for c in result.sections[0].lines[0].chords] == ["E", "A", "A"]
    assert result.bar_starts == ["ch_1_1_1", "ch_1_1_3"]
    assert [(c.startMs, c.endMs) for c in result.timing] == [(1500, 3000), (3000, 4000), (4000, 6000)]
    # Another chord, or most of a bar, is a bar of its own.
    for first in (Bar(0, 2, ("B",), (1.5,)), Bar(0, 2, ("E",), (0.5,))):
        assert len(layout([first, Bar(2, 4, ("E",), (2,))]).bar_starts) == 2


def test_very_long_audio_stays_within_the_section_limit() -> None:
    result = layout(bars(9_000))
    assert len(result.sections) <= MAX_DRAFT_SECTIONS
    assert len(result.bar_starts) == 9_000
