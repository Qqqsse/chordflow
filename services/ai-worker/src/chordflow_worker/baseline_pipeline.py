"""`baseline` processor: authorized audio → chord-only draft (contract 1.4.0).

Runs the numpy chord recogniser (`chords.analyze`) on the job's authorized
audio and lays the chords out bar by bar, grouped into timed sections. Key,
metre and tempo are estimates and the draft says so: no lyrics, no section
names and no confidence value. Only WAV can be decoded here; other containers
need the ffmpeg decoder that comes later in M8.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import asdict, dataclass, replace

from .artifacts import LocalArtifactStore, cache_key, fingerprint
from .baseline import load_wav
from .chords import Bar, RecognizerConfig, analyze
from .contracts import (
    AlignedChord,
    VocalActivity,
    PIPELINE_STAGES,
    ArtifactManifestEntry,
    ChartLine,
    ChartSection,
    ChordEvent,
    ClaimedJob,
    Draft,
    DraftDocument,
    DraftTarget,
    DraftTiming,
    ImportMetadata,
    Instrument,
    LlmUsage,
    PipelineStage,
    ProcessorInfo,
    QualityReport,
    QualitySpan,
    SourceReferenceInput,
    StageReport,
    VoicingPolicy,
)
from .pipeline import (
    STANDARD_TUNING,
    JobFailure,
    PipelineConfig,
    PipelineResult,
    ProgressCallback,
    authorized_audio,
    clean_line,
)
from .voice import STEP_MS, vocal_activity

BARS_PER_LINE = 4
LINES_PER_SECTION = 4
#: The contract allows 200 sections; long audio gets longer sections instead of failing.
MAX_DRAFT_SECTIONS = 150
#: Document extension read by the chart viewer: ids of the chords that begin a bar.
GRID_EXTENSION = "x-chordflow.grid"


def clock(seconds: float) -> str:
    whole = int(seconds)
    return f"{whole // 60}:{whole % 60:02d}"


def milliseconds(seconds: float) -> int:
    return round(seconds * 1000)


@dataclass(frozen=True)
class Layout:
    sections: list[ChartSection]
    #: Ids of the chords that begin a bar.
    bar_starts: list[str]
    timing: list[AlignedChord]


def _without_pickups(bars: Sequence[Bar]) -> list[Bar]:
    """Bars with chords. A chord that enters just before a bar, out of silence,
    and goes on through it belongs to that bar instead of making one of its own."""
    kept: list[Bar] = []
    for bar in reversed(bars):
        following = kept[-1] if kept else None
        if (
            following is not None
            and len(bar.chords) == 1
            and bar.chords[0] == following.chords[0]
            and bar.starts[0] > bar.start
            and bar.end == following.start
            and bar.end - bar.starts[0] < (following.end - following.start) / 2
        ):
            kept[-1] = replace(following, starts=(bar.starts[0], *following.starts[1:]))
        elif bar.chords:
            kept.append(bar)
    return kept[::-1]


def layout(bars: Sequence[Bar]) -> Layout:
    """Four bars per line, every bar naming its chord."""
    sounding = _without_pickups(bars)
    lines = [sounding[i : i + BARS_PER_LINE] for i in range(0, len(sounding), BARS_PER_LINE)]
    per_section = max(LINES_PER_SECTION, math.ceil(len(lines) / MAX_DRAFT_SECTIONS))
    sections: list[ChartSection] = []
    starts: list[str] = []
    timing: list[AlignedChord] = []
    for s, first in enumerate(range(0, len(lines), per_section), start=1):
        group = lines[first : first + per_section]
        rows: list[ChartLine] = []
        for n, line in enumerate(group, start=1):
            events: list[ChordEvent] = []
            for bar in line:
                for position, symbol in enumerate(bar.chords):
                    chord_id = f"ch_{s}_{n}_{len(events) + 1}"
                    events.append(ChordEvent(id=chord_id, symbol=symbol, anchor=None))
                    if position == 0:
                        starts.append(chord_id)
                    last = position + 1 == len(bar.chords)
                    timing.append(
                        AlignedChord(
                            chordOccurrenceId=chord_id,
                            startMs=milliseconds(bar.starts[position]),
                            endMs=milliseconds(bar.end if last else bar.starts[position + 1]),
                            # Beat positions are estimates nobody has measured.
                            status="uncertain",
                        )
                    )
            rows.append(ChartLine(id=f"line_{s}_{n}", text="", chords=events))
        sections.append(
            ChartSection(
                id=f"sec_{s}",
                kind="other",
                label=f"{clock(group[0][0].start)}–{clock(group[-1][-1].end)}",
                lines=rows,
            )
        )
    return Layout(sections, starts, timing)


def run_baseline_pipeline(
    job: ClaimedJob,
    store: LocalArtifactStore,
    config: PipelineConfig,
    on_stage: ProgressCallback,
) -> PipelineResult:
    version = config.worker_version
    stages: list[StageReport] = []
    step = iter(range(len(PIPELINE_STAGES)))

    def begin(stage: PipelineStage) -> None:
        on_stage(stage, next(step) / len(PIPELINE_STAGES))

    def report(stage: PipelineStage, processor_id: str, skipped: str | None = None) -> None:
        stages.append(
            StageReport(
                stage=stage,
                processorId=processor_id,
                processorVersion=version,
                status="ok" if skipped is None else "skipped",
                note=skipped,
            )
        )

    begin("resolve_source")
    if not isinstance(job.input, SourceReferenceInput):
        raise JobFailure("SOURCE_UNSUPPORTED", "baseline 處理器只分析音訊", retryable=False)
    if job.options.llmReview != "disabled":
        raise JobFailure("SOURCE_UNSUPPORTED", "baseline 處理器不支援審查器", retryable=False)

    recognition = RecognizerConfig()
    with authorized_audio(job, config, begin) as (audio, probe):
        report("resolve_source", "baseline.source")
        if audio.format != "wav":
            raise JobFailure(
                "SOURCE_UNSUPPORTED",
                f"baseline 處理器目前只能解碼 WAV，這份音訊是 {audio.format.upper()}",
                retryable=False,
            )
        report("decode_and_probe_audio", "baseline.wav")
        begin("chord_recognition")
        try:
            samples, rate = load_wav(audio.path)
        except ValueError:
            raise JobFailure("AUDIO_INVALID", "不支援這個 WAV 的取樣格式", retryable=False) from None
        analysis = analyze(samples, rate, recognition)
        levels = vocal_activity(samples, rate)
        input_fingerprint = f"sha256:{audio.sha256}"
        duration = probe.duration_seconds
        duration_ms = max(1, milliseconds(len(samples) / rate))
    report("chord_recognition", "baseline.chords")

    chart = layout(analysis.bars)
    sections = chart.sections
    if not sections:
        raise JobFailure("AUDIO_INVALID", "音訊中沒有辨識到和弦（可能是靜音）", retryable=False)

    config_hash = fingerprint(asdict(recognition))
    manifest: list[ArtifactManifestEntry] = []

    def store_artifact(
        kind: str, processor_id: str, payload: object, parents: list[ArtifactManifestEntry]
    ) -> ArtifactManifestEntry:
        stored = store.write_json(job.id, job.attempt, kind, payload)
        upstream = fingerprint([p.cacheKey for p in parents]) if parents else input_fingerprint
        entry = ArtifactManifestEntry(
            id=f"art_{job.id}_{kind}",
            kind=kind,  # type: ignore[arg-type]
            cacheKey=cache_key(
                kind=kind,
                input_fingerprint=upstream,
                processor_id=processor_id,
                processor_version=version,
                config_hash=config_hash,
            ),
            storagePath=stored.storage_path,
            contentDigest=stored.content_digest,
            byteSize=stored.byte_size,
            mediaType="application/json",
            parentArtifactIds=[p.id for p in parents],
        )
        manifest.append(entry)
        return entry

    source = store_artifact(
        "source_metadata",
        "baseline.source",
        {"title": job.title, "inputKind": job.input.kind, "durationSeconds": duration},
        [],
    )
    timeline = store_artifact(
        "chord_timeline",
        "baseline.chords",
        {
            "timebase": "seconds",
            "segments": [
                {"start": round(s.start, 3), "end": round(s.end, 3), "label": s.label}
                for s in analysis.segments
            ],
            "bars": [round(bar.start, 3) for bar in analysis.bars],
            "key": analysis.key,
            "beatsPerBar": analysis.beats_per_bar,
            "bpm": None if analysis.bpm is None else round(analysis.bpm, 1),
        },
        [],
    )

    begin("lyric_alignment")
    report("lyric_alignment", "baseline.lyrics", "沒有歌詞，只產生和弦")

    begin("fusion")
    document = DraftDocument(
        schemaVersion="1.0.0",
        language="und",
        # Titles may come from a video platform: the chart contract wants NFC, no controls.
        title=clean_line(job.title) or job.id,
        concertKey=analysis.key,
        timeSignature=f"{analysis.beats_per_bar}/4",
        defaultBpm=None if analysis.bpm is None else round(analysis.bpm),
        instrument=Instrument(type="guitar", tuning=STANDARD_TUNING),
        sections=sections,
        voicingPolicy=VoicingPolicy(
            mode="recommended", defaultDifficulty="easy", occurrenceOverrides={}
        ),
        importMetadata=ImportMetadata(format="ai_draft", unhandledDirectives=[]),
        extensions={GRID_EXTENSION: {"version": 1, "barStarts": chart.bar_starts}},
    )
    store_artifact(
        "fusion_draft",
        "baseline.fusion",
        document.model_dump(mode="json", exclude_unset=True),
        [timeline, source],
    )
    report("fusion", "baseline.fusion")

    begin("rule_validator")
    report("rule_validator", "rules", "調性是推估值，不拿來檢查和弦")
    begin("llm_reviewer")
    report("llm_reviewer", "llm.disabled", "未啟用")
    begin("draft_producer")
    report("draft_producer", "baseline.draft")

    quality = QualityReport(
        analysis="audio",
        overallConfidence=None,
        spans=[
            QualitySpan(
                target=DraftTarget(sectionId=section.id, lineId=None, chordId=None),
                reason="unaligned",
                message="從音訊推估的和弦、小節與調性，沒有歌詞；只辨識大、小三和弦、常見的七和弦、sus4、add9 與低音",
                source="processor",
            )
            for section in sections
        ],
        suggestions=[],
        stages=stages,
        llm=LlmUsage(provider="disabled", calls=0, maxCalls=0, budgetExceeded=False),
    )
    return PipelineResult(
        processor=ProcessorInfo(id="baseline", version=version),
        draft=Draft(
            document=document,
            quality=quality,
            timing=DraftTiming(
                timebase="recording_start_ms",
                recordingDurationMs=duration_ms,
                alignedChords=chart.timing,
                vocalActivity=VocalActivity(stepMs=STEP_MS, levels=levels),
            ),
        ),
        artifacts=manifest,
    )
