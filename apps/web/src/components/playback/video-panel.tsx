'use client';

import type { RefObject } from 'react';
import { embedUrl, watchUrl } from '@/lib/youtube-embed';

const EMBED_REFUSED = new Set([101, 150]);

function errorText(code: number): string {
  if (EMBED_REFUSED.has(code)) return '這支影片的擁有者不允許在其他網站播放，無法同步。';
  if (code === 100) return '這支影片已移除或設為私人。';
  return `影片無法播放（錯誤 ${String(code)}）。`;
}

/** The official player, visible while it plays; nothing is loaded before the reader asks. */
export function VideoPanel({
  videoId,
  frame,
  open,
  errorCode,
  following,
  canFollow,
  onFollowingChange,
  onStart,
  onClose,
}: {
  videoId: string;
  frame: RefObject<HTMLIFrameElement | null>;
  open: boolean;
  errorCode: number | null;
  following: boolean;
  canFollow: boolean;
  onFollowingChange: (following: boolean) => void;
  onStart: () => void;
  onClose: () => void;
}) {
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onStart}
          className="min-h-11 rounded-md bg-ink px-4 text-sm font-medium text-surface"
        >
          ▶ 播放影片並標出和弦
        </button>
        <span className="text-xs text-ink-muted">按下後才會連到 YouTube，用官方播放器播放。</span>
      </div>
    );
  }
  return (
    <section aria-label="影片播放" className="space-y-2" data-testid="video-panel">
      <iframe
        ref={frame}
        src={embedUrl(videoId, window.location.origin)}
        title="YouTube 播放器"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video min-h-[200px] w-full rounded-md border border-border"
      />
      {errorCode !== null && (
        <p role="alert" className="text-sm">
          {errorText(errorCode)}{' '}
          <a className="underline" href={watchUrl(videoId)} target="_blank" rel="noreferrer">
            到 YouTube 觀看
          </a>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
        {canFollow && (
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={following}
              onChange={(event) => {
                onFollowingChange(event.target.checked);
              }}
            />
            畫面跟著和弦捲動
          </label>
        )}
        <button type="button" onClick={onClose} className="min-h-11 underline">
          關閉影片
        </button>
      </div>
      <p className="text-xs text-ink-muted">點譜上的和弦可以跳到那個位置。</p>
    </section>
  );
}
