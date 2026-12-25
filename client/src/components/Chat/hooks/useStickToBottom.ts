'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Within this many px of the end still counts as "at the bottom". */
const BOTTOM_THRESHOLD_PX = 48;
/** Room left above an element too tall to centre. */
const TOP_GAP_PX = 24;
/** Room left around a revealed element. */
const REVEAL_GAP_PX = 8;

const isNearEnd = (el: HTMLElement) =>
  el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_THRESHOLD_PX;

/**
 * Keeps a scroll container pinned to its end while content grows (streaming), until the
 * reader scrolls up. `dep` / `extraDep` are whatever changes when content changes (the
 * messages array, the status or error shown below it); a ResizeObserver on the content
 * also re-pins when it grows without a dependency changing (error panel, code block
 * layout). Older rows added at the top leave the view where it is. `atBottom` drives a
 * "scroll to bottom" button; `scrollToBottom` also re-pins.
 */
export function useStickToBottom(dep: unknown, extraDep?: unknown) {
  const ref = useRef<HTMLDivElement | null>(null);
  const stuck = useRef(true);
  /** Between `reveal` and `resume`: scrolling to the end does not start following it. */
  const revealing = useRef(false);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const near = isNearEnd(el);
      stuck.current = near && !revealing.current;
      setAtBottom(near);
    };
    el.addEventListener('scroll', onScroll, { passive: true });

    let observer: ResizeObserver | undefined;
    const content = el.firstElementChild;
    if (content && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (stuck.current) el.scrollTop = el.scrollHeight;
      });
      observer.observe(content);
    }
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer?.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [dep, extraDep]);

  // Rows added above the first message (`[data-message-row]`) must not move what is being
  // read: scroll by however much the row that was first has moved. The container needs
  // `overflow-anchor: none`, or the browser corrects a second time.
  const anchor = useRef<{ row: HTMLElement; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const kept = anchor.current;
    if (kept?.row.isConnected) {
      const moved = kept.row.offsetTop - kept.top;
      if (moved !== 0) el.scrollTop += moved;
    }
    const first = el.querySelector<HTMLElement>('[data-message-row]');
    anchor.current = first ? { row: first, top: first.offsetTop } : null;
  });

  const scrollToBottom = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    stuck.current = true;
    el.scrollTop = el.scrollHeight;
    setAtBottom(true);
  }, []);

  /**
   * Centres `target` (its top, when it is taller than the view) and stops following the
   * end. Instant on purpose: a smooth scroll is cut short by a streaming answer or by an
   * older page coming in.
   */
  const scrollToElement = useCallback((target: HTMLElement) => {
    const el = ref.current;
    if (!el) return;
    stuck.current = false;
    const spare = el.clientHeight - target.offsetHeight;
    el.scrollTop = target.offsetTop - Math.max(TOP_GAP_PX, spare / 2);
  }, []);

  /**
   * Scrolls the least that shows all of `target` (its top, when it is taller than the view)
   * and stops following the end until `resume`, so that growing content cannot push it out.
   */
  const reveal = useCallback((target: HTMLElement) => {
    const el = ref.current;
    if (!el) return;
    stuck.current = false;
    revealing.current = true;
    const top = target.offsetTop - REVEAL_GAP_PX;
    const bottom = target.offsetTop + target.offsetHeight + REVEAL_GAP_PX;
    if (top < el.scrollTop || bottom - top > el.clientHeight) el.scrollTop = top;
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
  }, []);

  /** Follows the end again if the reader is there. */
  const resume = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    revealing.current = false;
    stuck.current = isNearEnd(el);
    setAtBottom(stuck.current);
  }, []);

  return { ref, atBottom, scrollToBottom, scrollToElement, reveal, resume };
}
