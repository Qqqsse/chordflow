'use client';

import type { ChartDocument, ChartLyricsRequest } from '@chordflow/chart-schema';
import { useRouter } from 'next/navigation';
import { useState, type SubmitEvent } from 'react';
import { parseLyrics } from '@/lib/lyrics/lrc';
import { lyricsOrigin } from '@/lib/lyrics/origin';
import { sendLyrics } from './request';

const STEP_MS = 500;
const BUTTON = 'min-h-11 rounded-md border border-border px-3 text-sm disabled:opacity-50';
const FIELD = 'min-h-11 w-full rounded-md border border-border bg-surface px-3 text-sm';

type Form = 'search' | 'paste' | null;

const field = (form: HTMLFormElement, name: string) => {
  const value = new FormData(form).get(name);
  return typeof value === 'string' ? value.trim() : '';
};

/** Adds lyrics to a personal chart, moves them in time, replaces or removes them (ADR-007). */
export function LyricsPanel({
  arrangementId,
  chart,
  shiftMs,
  onShiftChange,
  onUntimed,
}: {
  arrangementId: string;
  chart: ChartDocument;
  /** Adjustment shown in the sheet but not saved yet. */
  shiftMs: number;
  onShiftChange: (shiftMs: number) => void;
  /** Lyrics without times: the reader marks where each line starts. */
  onUntimed: (lines: readonly string[]) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Form>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const origin = lyricsOrigin(chart);

  const send = async (label: string, request: ChartLyricsRequest) => {
    setBusy(label);
    setMessage(null);
    const reply = await sendLyrics(arrangementId, request);
    setBusy(null);
    if (!reply.ok) {
      setMessage(reply.message);
      if (request.action === 'find') setForm('search');
      return;
    }
    setForm(null);
    if (reply.data.status === 'untimed') {
      onUntimed(reply.data.lines);
      return;
    }
    router.refresh();
  };

  const search = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = field(event.currentTarget, 'title');
    const artist = field(event.currentTarget, 'artist');
    if (title !== '') void send('正在找歌詞…', { action: 'find', title, artist });
  };

  const paste = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { timed, lines } = parseLyrics(field(event.currentTarget, 'lyrics'));
    if (lines.length === 0) {
      setMessage('沒有讀到歌詞，請貼上文字。');
    } else if (timed === null) {
      onUntimed(lines);
    } else {
      void send('正在對齊歌詞…', { action: 'set', lines: timed, timebase: 'other_release' });
    }
  };

  const toggle = (next: Exclude<Form, null>) => {
    setMessage(null);
    setForm((current) => (current === next ? null : next));
  };

  return (
    <section
      aria-label="歌詞"
      className="space-y-3 rounded-md border border-border p-3"
      data-testid="lyrics-panel"
    >
      {origin === null ? (
        <p className="text-sm">這份譜還沒有歌詞。</p>
      ) : (
        <div className="space-y-1 text-sm">
          <p>
            {origin.source === 'lrclib'
              ? `歌詞來源：LRCLIB${origin.track === null ? '' : `（${origin.track}）`}`
              : '歌詞來源：自己貼上'}
          </p>
          <p className="text-xs text-ink-muted">
            {origin.alignment === 'uncertain'
              ? '無法確定歌詞從影片的哪裡開始，請播放影片，再用下面的按鈕調整。'
              : '和弦對到哪個字是推估的，可能差一兩個字。歌詞只存在這台電腦，只供自己使用。'}
          </p>
        </div>
      )}

      {origin !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={busy !== null}
            onClick={() => {
              onShiftChange(shiftMs - STEP_MS);
            }}
          >
            歌詞提早 0.5 秒
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy !== null}
            onClick={() => {
              onShiftChange(shiftMs + STEP_MS);
            }}
          >
            歌詞延後 0.5 秒
          </button>
          {shiftMs !== 0 && (
            <>
              <span className="text-sm" data-testid="lyrics-shift">
                {shiftMs < 0 ? '提早' : '延後'} {Math.abs(shiftMs) / 1000} 秒（尚未儲存）
              </span>
              <button
                type="button"
                className={BUTTON}
                disabled={busy !== null}
                onClick={() => void send('儲存中…', { action: 'shift', shiftMs })}
              >
                儲存調整
              </button>
              <button
                type="button"
                className="min-h-11 text-sm underline"
                onClick={() => {
                  onShiftChange(0);
                }}
              >
                取消
              </button>
            </>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {origin === null && (
          <button
            type="button"
            className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-surface disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => void send('正在找歌詞…', { action: 'find' })}
          >
            自動找歌詞
          </button>
        )}
        <button
          type="button"
          className={BUTTON}
          aria-expanded={form === 'search'}
          disabled={busy !== null}
          onClick={() => {
            toggle('search');
          }}
        >
          {origin === null ? '用歌名找' : '換一份歌詞'}
        </button>
        <button
          type="button"
          className={BUTTON}
          aria-expanded={form === 'paste'}
          disabled={busy !== null}
          onClick={() => {
            toggle('paste');
          }}
        >
          自己貼上
        </button>
        {origin !== null && (
          <button
            type="button"
            className="min-h-11 px-2 text-sm underline disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => void send('移除中…', { action: 'remove' })}
          >
            移除歌詞
          </button>
        )}
      </div>

      {form === 'search' && (
        <form
          aria-label="用歌名找歌詞"
          onSubmit={search}
          className="flex flex-wrap items-end gap-2 text-sm"
        >
          <label className="min-w-40 flex-1">
            歌名
            <input name="title" required maxLength={200} className={FIELD} />
          </label>
          <label className="min-w-40 flex-1">
            歌手（可不填）
            <input name="artist" maxLength={200} className={FIELD} />
          </label>
          <button type="submit" className={BUTTON} disabled={busy !== null}>
            找歌詞
          </button>
        </form>
      )}
      {form === 'paste' && (
        <form aria-label="貼上歌詞" onSubmit={paste} className="space-y-2 text-sm">
          <label className="block">
            歌詞（一行一句）
            <textarea
              name="lyrics"
              required
              rows={8}
              maxLength={60_000}
              className={`${FIELD} py-2`}
            />
          </label>
          <p className="text-xs text-ink-muted">
            有時間的 LRC 格式會自動對齊；只有文字時，下一步邊聽邊標出每一句的開始。
          </p>
          <button type="submit" className={BUTTON} disabled={busy !== null}>
            套用歌詞
          </button>
        </form>
      )}

      <p role="status" className="text-sm empty:hidden" data-testid="lyrics-status">
        {busy ?? message}
      </p>
    </section>
  );
}
