"""Draft layout of the `baseline` processor."""

from __future__ import annotations

from chordflow_worker.baseline import ChordSegment
from chordflow_worker.baseline_pipeline import MAX_DRAFT_SECTIONS, layout, sounding_chords


def chords(count: int) -> list[ChordSegment]:
    return [ChordSegment(i * 2.0, (i + 1) * 2.0, "C" if i % 2 == 0 else "G") for i in range(count)]


def test_silence_is_dropped_and_resumed_chords_are_listed_once() -> None:
    segments = [
        ChordSegment(0, 1, "N"),
        ChordSegment(1, 3, "Am"),
        ChordSegment(3, 4, "N"),
        ChordSegment(4, 6, "Am"),
        ChordSegment(6, 8, "F"),
    ]
    assert sounding_chords(segments) == [ChordSegment(1, 6, "Am"), ChordSegment(6, 8, "F")]
    assert sounding_chords([ChordSegment(0, 5, "N")]) == []


def test_layout_groups_four_chords_per_line_with_time_labels() -> None:
    sections = layout(chords(37))
    assert [len(s.lines) for s in sections] == [4, 4, 2]
    assert [len(n.chords) for n in sections[-1].lines] == [4, 1]
    assert [s.label for s in sections] == ["0:00–0:32", "0:32–1:04", "1:04–1:14"]
    ids = [i for s in sections for n in s.lines for i in (s.id, n.id, *(c.id for c in n.chords))]
    assert len(set(ids)) == len(set(s.id for s in sections)) + 10 + 37


def test_very_long_audio_stays_within_the_section_limit() -> None:
    sections = layout(chords(9_000))
    assert len(sections) <= MAX_DRAFT_SECTIONS
    assert sum(len(n.chords) for s in sections for n in s.lines) == 9_000
