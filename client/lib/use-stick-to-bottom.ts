'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Within this many px of the end still counts as "at the bottom". */
const BOTTOM_THRESHOLD_PX = 48;

/**
 * Keeps a scroll container pinned to its end while content grows (streaming), until the
 * reader scrolls up. `dep` is whatever changes when content changes (the messages array).
 * `atBottom` drives a "scroll to bottom" button; `scrollToBottom` also re-pins.
 */
export function useStickToBottom(dep: unknown) {
  const ref = useRef<HTMLDivElement | null>(null);
  const stuck = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_THRESHOLD_PX;
      stuck.current = near;
      setAtBottom(near);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [dep]);

  const scrollToBottom = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    stuck.current = true;
    el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  }, []);

  return { ref, atBottom, scrollToBottom };
}
