"""`baseline` processor: authorized audio → chord-only draft (contract 1.2.0, M8-3 step 2).

Runs the numpy chord recognition baseline on the job's authorized audio and
lays the recognised chords out in reading order, grouped into timed sections.
It claims only what it measured: no lyrics, no key, no section names and no
confidence value. Only WAV can be decoded here; other containers need the
ffmpeg decoder that comes later in M8.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import asdict

from .artifacts import LocalArtifactStore, cache_key, fingerprint
from .baseline import NO_CHORD, BaselineConfig, ChordSegment, load_wav, recognize
from .contracts import (
    PIPELINE_STAGES,
    ArtifactManifestEntry,
    ChartLine,
    ChartSection,
    ChordEvent,
    ClaimedJob,
    Draft,
    DraftDocument,
    DraftTarget,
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

CHORDS_PER_LINE = 4
LINES_PER_SECTION = 4
#: The contract allows 200 sections; long audio gets longer sections instead of failing.
MAX_DRAFT_SECTIONS = 150


def sounding_chords(segments: Sequence[ChordSegment]) -> list[ChordSegment]:
    """Segments without "N"; the same chord resumed after a silence is listed once."""
    chords: list[ChordSegment] = []
    for segment in segments:
        if segment.label == NO_CHORD:
            continue
        if chords and chords[-1].label == segment.label:
            chords[-1] = ChordSegment(chords[-1].start, segment.end, segment.label)
        else:
            chords.append(segment)
    return chords


def clock(seconds: float) -> str:
    whole = int(seconds)
    return f"{whole // 60}:{whole % 60:02d}"


def layout(chords: Sequence[ChordSegment]) -> list[ChartSection]:
    lines = [chords[i : i + CHORDS_PER_LINE] for i in range(0, len(chords), CHORDS_PER_LINE)]
    per_section = max(LINES_PER_SECTION, math.ceil(len(lines) / MAX_DRAFT_SECTIONS))
    sections: list[ChartSection] = []
    for s, first in enumerate(range(0, len(lines), per_section), start=1):
        group = lines[first : first + per_section]
        sections.append(
            ChartSection(
                id=f"sec_{s}",
                kind="other",
                label=f"{clock(group[0][0].start)}–{clock(group[-1][-1].end)}",
                lines=[
                    ChartLine(
                        id=f"line_{s}_{n}",
                        text="",
                        chords=[
                            ChordEvent(id=f"ch_{s}_{n}_{c}", symbol=chord.label, anchor=None)
                            for c, chord in enumerate(line, start=1)
                        ],
                    )
                    for n, line in enumerate(group, start=1)
                ],
            )
        )
    return sections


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

    recognition = BaselineConfig()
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
        segments = recognize(samples, rate, recognition)
        input_fingerprint = f"sha256:{audio.sha256}"
        duration = probe.duration_seconds
    report("chord_recognition", "baseline.chords")

    chords = sounding_chords(segments)
    if not chords:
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
                for s in segments
            ],
        },
        [],
    )

    begin("lyric_alignment")
    report("lyric_alignment", "baseline.lyrics", "沒有歌詞，只產生和弦")

    begin("fusion")
    sections = layout(chords)
    document = DraftDocument(
        schemaVersion="1.0.0",
        language="und",
        # Titles may come from a video platform: the chart contract wants NFC, no controls.
        title=clean_line(job.title) or job.id,
        concertKey=None,
        timeSignature=None,
        defaultBpm=None,
        instrument=Instrument(type="guitar", tuning=STANDARD_TUNING),
        sections=sections,
        voicingPolicy=VoicingPolicy(
            mode="recommended", defaultDifficulty="easy", occurrenceOverrides={}
        ),
        importMetadata=ImportMetadata(format="ai_draft", unhandledDirectives=[]),
    )
    store_artifact(
        "fusion_draft",
        "baseline.fusion",
        document.model_dump(mode="json", exclude_unset=True),
        [timeline, source],
    )
    report("fusion", "baseline.fusion")

    begin("rule_validator")
    report("rule_validator", "rules", "調性未知，無法檢查順階和弦")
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
                message="依時間排列的和弦，沒有歌詞、小節與段落資訊；只辨識大、小三和弦",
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
        draft=Draft(document=document, quality=quality),
        artifacts=manifest,
    )
