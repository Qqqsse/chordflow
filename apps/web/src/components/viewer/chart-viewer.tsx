'use client';

import type { ChartDocument, VocalActivity } from '@chordflow/chart-schema';
import { transposeChartDisplay } from '@chordflow/music-theory';
import { useEffect, useMemo, useReducer, useRef, useState, type MouseEvent } from 'react';
import type { TimedChord } from '@/components/playback/timeline';
import { useFollowChord } from '@/components/playback/use-follow-chord';
import { useVideoPlayback } from '@/components/playback/use-video-playback';
import { VideoPanel } from '@/components/playback/video-panel';
import { ChartSummary } from './chart-summary';
import { ChordSheet } from './chord-sheet';
import { ViewerControls } from './viewer-controls';
import { PagedSheet } from './paged-sheet';
import { PlayerBar } from './player-bar';
import { useAutoscroll } from './use-autoscroll';
import { VoicingStrip } from './voicing-strip';
import {
  DEFAULT_VIEWER_STATE,
  viewerReducer,
  type ViewerAction,
  type ViewerState,
} from './viewer-state';

/** Keyboard shortcuts; ignored while typing in a form field. */
export const VIEWER_SHORTCUTS: Readonly<Record<string, ViewerAction>> = {
  '+': { type: 'transpose', delta: 1 },
  '=': { type: 'transpose', delta: 1 },
  '-': { type: 'transpose', delta: -1 },
  '0': { type: 'resetTranspose' },
};

/** Autoscroll toggle key (handled separately because it is not a reducer action). */
export const AUTOSCROLL_KEY = 'p';

export interface ViewerPlayback {
  videoId: string;
  chords: readonly TimedChord[];
  lyrics: readonly TimedChord[];
  /** How much each moment sounds like singing; helps place chords when lyrics move. */
  vocalActivity?: VocalActivity;
}

export function ChartViewer({
  chart,
  playback = null,
  initialState = DEFAULT_VIEWER_STATE,
  onStateChange,
}: {
  chart: ChartDocument;
  /** The video this chart was made from and when each chord and lyric line sounds in it. */
  playback?: ViewerPlayback | null;
  /** e.g. the signed-in reader's saved preferences. */
  initialState?: ViewerState;
  /** Called after each change made by the reader (not for the initial state). */
  onStateChange?: (state: ViewerState) => void;
}) {
  const [state, dispatch] = useReducer(viewerReducer, initialState);
  const reported = useRef(state);
  useEffect(() => {
    if (reported.current === state) return;
    reported.current = state;
    onStateChange?.(state);
  }, [state, onStateChange]);
  const autoscroll = useAutoscroll(state.scrollSpeed);
  const { toggle: toggleAutoscroll } = autoscroll;
  const video = useVideoPlayback(playback?.chords, playback?.lyrics);
  const [following, setFollowing] = useState(true);
  const continuous = state.readingMode === 'continuous';
  useFollowChord(
    video.activeChordId,
    video.playing && following && continuous && autoscroll.status !== 'running',
  );
  const seekToClicked = (event: MouseEvent<HTMLDivElement>) => {
    if (!video.open || !(event.target instanceof Element)) return;
    const id = event.target.closest('[data-chord-id]')?.getAttribute('data-chord-id');
    if (id != null) video.seekToChord(id);
  };
  const notation = chart.concertKey === null ? 'letters' : state.notation;
  const display = useMemo(
    () =>
      transposeChartDisplay(chart, {
        transposeSemitones: state.transposeSemitones,
        capoFret: state.capoFret,
        show: state.show,
        notation,
      }),
    [chart, state.transposeSemitones, state.capoFret, state.show, notation],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))
      ) {
        return;
      }
      if (event.key === AUTOSCROLL_KEY) {
        event.preventDefault();
        toggleAutoscroll();
        return;
      }
      const action = VIEWER_SHORTCUTS[event.key];
      if (action) {
        event.preventDefault();
        dispatch(action);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [toggleAutoscroll]);

  const sheet = (
    <ChordSheet
      chart={chart}
      display={display}
      fontSize={state.fontSize}
      activeChordId={video.activeChordId}
      activeLineId={video.activeLineId}
    />
  );
  const pages = state.readingMode === 'pages' && (
    <PagedSheet
      layoutKey={`${String(state.fontSize)}|${state.notation}|${String(state.transposeSemitones)}|${String(state.capoFret)}|${state.show}`}
    >
      {sheet}
    </PagedSheet>
  );

  return (
    <div className="space-y-6">
      <ChartSummary chart={chart} display={display} capoFret={state.capoFret} />
      <ViewerControls state={{ ...state, notation }} dispatch={dispatch} display={display} />
      <PlayerBar state={state} dispatch={dispatch} autoscroll={autoscroll} />
      <div className={video.open ? 'video-layout' : 'space-y-6'}>
        {playback !== null && (
          <div className={video.open ? 'video-side' : undefined}>
            <VideoPanel
              videoId={playback.videoId}
              frame={video.frame}
              open={video.open}
              errorCode={video.errorCode}
              following={following}
              canFollow={continuous}
              onFollowingChange={setFollowing}
              onStart={video.start}
              onClose={video.close}
            />
          </div>
        )}
        {/* A pointer shortcut only: the player itself has keyboard seeking. */}
        <div className={video.open ? 'chords-seekable' : undefined} onClick={seekToClicked}>
          {pages === false ? sheet : pages}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-ink-muted">
          快捷鍵：+／− 移調、0 回原調、P 開始／暫停捲動；分頁模式用 ←／→ 翻頁。
        </p>
        <button
          type="button"
          className="min-h-11 shrink-0 rounded-md border border-border px-3 text-sm"
          aria-pressed={state.showDiagrams}
          onClick={() => {
            dispatch({ type: 'toggleDiagrams' });
          }}
        >
          指法圖
        </button>
      </div>
      {state.showDiagrams && (
        <VoicingStrip chart={chart} display={display} state={state} dispatch={dispatch} />
      )}
    </div>
  );
}
