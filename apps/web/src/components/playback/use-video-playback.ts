'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LISTEN_MESSAGE,
  YOUTUBE_EMBED_ORIGIN,
  commandMessage,
  parsePlayerMessage,
} from '@/lib/youtube-embed';
import { chordAt, clockNow, type Clock, type TimedChord } from './timeline';

const TICK_MS = 80;
const HANDSHAKE_MS = 250;
const STOPPED: Clock = { timeMs: 0, at: 0, rate: 1, playing: false };

const NOTHING: readonly TimedChord[] = [];

/** Follows the embedded player and reports which chord sounds and which line is sung. */
export function useVideoPlayback(
  chords: readonly TimedChord[] = NOTHING,
  lines: readonly TimedChord[] = NOTHING,
) {
  const frame = useRef<HTMLIFrameElement>(null);
  const clock = useRef<Clock>(STOPPED);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [activeChordId, setActiveChordId] = useState<string | null>(null);
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<number | null>(null);

  const send = useCallback((message: string) => {
    frame.current?.contentWindow?.postMessage(message, YOUTUBE_EMBED_ORIGIN);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let connected = false;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_EMBED_ORIGIN) return;
      if (event.source !== frame.current?.contentWindow) return;
      const update = parsePlayerMessage(event.data);
      if (update === null) return;
      if (!connected) {
        connected = true;
        send(commandMessage('addEventListener', ['onStateChange']));
        send(commandMessage('addEventListener', ['onError']));
      }
      if (update.errorCode !== undefined) setErrorCode(update.errorCode);
      const now = performance.now();
      const previous = clock.current;
      clock.current = {
        timeMs: update.timeMs ?? clockNow(previous, now),
        at: now,
        rate: update.rate ?? previous.rate,
        playing: update.playing ?? previous.playing,
      };
      setPlaying(clock.current.playing);
    };
    window.addEventListener('message', onMessage);
    // The player only answers once it has loaded, so ask until it does.
    const handshake = setInterval(() => {
      if (connected) clearInterval(handshake);
      else send(LISTEN_MESSAGE);
    }, HANDSHAKE_MS);
    return () => {
      window.removeEventListener('message', onMessage);
      clearInterval(handshake);
    };
  }, [open, send]);

  // Apart from the connection: new times (moved lyrics) must not restart the player's handshake.
  useEffect(() => {
    if (!open) return undefined;
    const tick = setInterval(() => {
      const now = clockNow(clock.current, performance.now());
      setActiveChordId(chordAt(chords, now));
      setActiveLineId(chordAt(lines, now));
    }, TICK_MS);
    return () => {
      clearInterval(tick);
    };
  }, [open, chords, lines]);

  const start = useCallback(() => {
    clock.current = STOPPED;
    setErrorCode(null);
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    clock.current = STOPPED;
    setOpen(false);
    setPlaying(false);
    setActiveChordId(null);
    setActiveLineId(null);
    setErrorCode(null);
  }, []);

  const seekTo = useCallback(
    (ms: number) => {
      clock.current = { ...clock.current, timeMs: ms, at: performance.now() };
      send(commandMessage('seekTo', [ms / 1000, true]));
      send(commandMessage('playVideo'));
    },
    [send],
  );

  const seekToChord = useCallback(
    (id: string) => {
      const chord = chords.find((c) => c.id === id);
      if (chord !== undefined) seekTo(chord.startMs);
    },
    [chords, seekTo],
  );

  /** Where the player is now, in milliseconds. */
  const position = useCallback(() => clockNow(clock.current, performance.now()), []);

  return {
    frame,
    open,
    playing,
    activeChordId,
    activeLineId,
    errorCode,
    start,
    close,
    seekTo,
    seekToChord,
    position,
  };
}
