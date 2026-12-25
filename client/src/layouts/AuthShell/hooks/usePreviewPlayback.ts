'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  advance,
  finalState,
  initialState,
  type PreviewMessage,
  type PreviewState,
} from '../libs/previewTimeline';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

function getSnapshot() {
  return window.matchMedia(QUERY).matches;
}

function getServerSnapshot() {
  return false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Drives the scripted conversation; every timer is cleared on unmount. */
export function usePreviewPlayback(script: PreviewMessage[]): PreviewState {
  const reduced = usePrefersReducedMotion();
  const [state, setState] = useState<PreviewState>(initialState);

  useEffect(() => {
    if (reduced) return;
    let current = initialState;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const { next, wait } = advance(script, current);
      timer = setTimeout(() => {
        current = next;
        setState(next);
        tick();
      }, wait);
    };
    tick();
    return () => clearTimeout(timer);
  }, [reduced, script]);

  return reduced ? finalState(script) : state;
}
