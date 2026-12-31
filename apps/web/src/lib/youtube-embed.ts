/*
 * Official YouTube embedded player (SPEC §8, ADR-004 stage 3), privacy-enhanced
 * host. The page talks to it with postMessage, the channel Google's own iframe
 * script uses, so no third-party script runs in this origin.
 */
export const YOUTUBE_EMBED_ORIGIN = 'https://www.youtube-nocookie.com';

export function embedUrl(videoId: string, pageOrigin: string): string {
  const url = new URL(`/embed/${encodeURIComponent(videoId)}`, YOUTUBE_EMBED_ORIGIN);
  url.search = new URLSearchParams({
    enablejsapi: '1',
    autoplay: '1',
    playsinline: '1',
    rel: '0',
    origin: pageOrigin,
  }).toString();
  return url.href;
}

export const watchUrl = (videoId: string) =>
  `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

export const LISTEN_MESSAGE = JSON.stringify({ event: 'listening', channel: 'widget' });

export function commandMessage(func: string, args: readonly unknown[] = []): string {
  return JSON.stringify({ event: 'command', func, args });
}

export interface PlayerUpdate {
  timeMs?: number;
  playing?: boolean;
  rate?: number;
  /** YouTube error number, e.g. 101/150: the owner does not allow embedding. */
  errorCode?: number;
}

const PLAYING = 1;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Reads one message from the player; null for anything that is not a known update. */
export function parsePlayerMessage(data: unknown): PlayerUpdate | null {
  if (typeof data !== 'string') return null;
  let message: unknown;
  try {
    message = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(message)) return null;
  const { event, info } = message;
  if (event === 'onReady') return {};
  if (event === 'onError' && typeof info === 'number') return { errorCode: info };
  if (event === 'onStateChange' && typeof info === 'number') return { playing: info === PLAYING };
  if ((event === 'infoDelivery' || event === 'initialDelivery') && isRecord(info)) {
    const update: PlayerUpdate = {};
    if (typeof info.currentTime === 'number') update.timeMs = info.currentTime * 1000;
    if (typeof info.playerState === 'number') update.playing = info.playerState === PLAYING;
    if (typeof info.playbackRate === 'number') update.rate = info.playbackRate;
    return update;
  }
  return null;
}
