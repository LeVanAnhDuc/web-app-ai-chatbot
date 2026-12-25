'use client';

import { useEffect, useRef, type RefObject } from 'react';

/** Calls `load` when the returned element, placed after a list, scrolls into view. */
export function useLoadMore(
  enabled: boolean,
  load: () => unknown,
): RefObject<HTMLDivElement | null> {
  const sentinel = useRef<HTMLDivElement>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !enabled) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) latest.current();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);
  return sentinel;
}
