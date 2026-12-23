'use client';

import { useEffect, useRef } from 'react';

/** After scrolling by hand, the reader is left alone for a while. */
const HANDS_OFF_MS = 5000;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** Keeps the sounding chord in the middle part of the window. */
export function useFollowChord(chordId: string | null, enabled: boolean) {
  const pausedUntil = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const pause = () => {
      pausedUntil.current = performance.now() + HANDS_OFF_MS;
    };
    const onKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) pause();
    };
    window.addEventListener('wheel', pause, { passive: true });
    window.addEventListener('touchmove', pause, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', pause);
      window.removeEventListener('touchmove', pause);
      window.removeEventListener('keydown', onKey);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || chordId === null || performance.now() < pausedUntil.current) return;
    const element = document.querySelector(`[data-chord-id="${CSS.escape(chordId)}"]`);
    if (element === null) return;
    const { top, bottom } = element.getBoundingClientRect();
    if (top >= window.innerHeight * 0.35 && bottom <= window.innerHeight * 0.7) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
  }, [chordId, enabled]);
}
