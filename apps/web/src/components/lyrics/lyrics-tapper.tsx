'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useVideoPlayback } from '@/components/playback/use-video-playback';
import { embedUrl } from '@/lib/youtube-embed';
import { sendLyrics } from './request';

/** Going back also rewinds this far before the line that is marked again. */
const REWIND_MS = 3000;

/** Lyrics without times: the reader listens and marks the start of each line. */
export function LyricsTapper({
  arrangementId,
  videoId,
  lines,
  onDone,
}: {
  arrangementId: string;
  videoId: string;
  lines: readonly string[];
  onDone: () => void;
}) {
  const router = useRouter();
  const { frame, open, playing, errorCode, start, seekTo, position } = useVideoPlayback();
  const [marks, setMarks] = useState<readonly number[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const next = lines[marks.length];

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const reply = await sendLyrics(arrangementId, {
      action: 'set',
      timebase: 'recording',
      lines: marks.map((startMs, i) => ({ startMs, text: lines[i] ?? '' })),
    });
    setSaving(false);
    if (!reply.ok) {
      setMessage(reply.message);
      return;
    }
    router.refresh();
    onDone();
  };

  return (
    <section
      aria-label="標出歌詞時間"
      className="space-y-3 rounded-md border border-border p-3"
      data-testid="lyrics-tapper"
    >
      <h2 className="font-semibold">標出每一句的開始</h2>
      <p className="text-sm text-ink-muted">
        播放影片，每一句開始唱的時候按一下按鈕。按錯可以退回一句。
      </p>
      {open ? (
        <iframe
          ref={frame}
          src={embedUrl(videoId, window.location.origin)}
          title="YouTube 播放器"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          className="aspect-video min-h-[200px] w-full max-w-xl rounded-md border border-border"
        />
      ) : (
        <button
          type="button"
          onClick={start}
          className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-surface"
        >
          ▶ 播放影片（會連到 YouTube）
        </button>
      )}
      {errorCode !== null && (
        <p role="alert" className="text-sm">
          影片無法在這裡播放，請改貼有時間的 LRC 歌詞。
        </p>
      )}
      {next === undefined ? (
        <p className="text-sm">全部標完了。</p>
      ) : (
        <button
          type="button"
          disabled={!playing}
          onClick={() => {
            const now = Math.round(position());
            setMarks((current) => [...current, Math.max(now, current.at(-1) ?? 0)]);
          }}
          className="min-h-16 w-full max-w-xl rounded-md border-2 border-accent px-4 text-left text-lg disabled:opacity-50"
        >
          <span className="block text-xs text-ink-muted">
            這一句開始唱時按下（{marks.length + 1}／{lines.length}）
          </span>
          {next}
        </button>
      )}
      <div className="flex flex-wrap gap-2 text-sm">
        <button
          type="button"
          className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50"
          disabled={marks.length === 0 || saving}
          onClick={() => {
            seekTo(Math.max(0, (marks.at(-1) ?? 0) - REWIND_MS));
            setMarks((current) => current.slice(0, -1));
          }}
        >
          退回一句
        </button>
        <button
          type="button"
          className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50"
          disabled={next !== undefined || saving}
          onClick={() => void save()}
        >
          儲存歌詞
        </button>
        <button type="button" className="min-h-11 px-2 underline" onClick={onDone}>
          取消
        </button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {saving ? '儲存中…' : message}
      </p>
    </section>
  );
}
