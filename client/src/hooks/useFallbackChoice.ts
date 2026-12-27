'use client';

import { useCallback, useState } from 'react';

export const FALLBACK_STORAGE_KEY = 'ai-chatbot:fallback';

function readStored(): boolean {
  try {
    return localStorage.getItem(FALLBACK_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Whether another model may answer when the chosen one fails (FR-34); on unless it was switched
 * off in this browser.
 */
export function useFallbackChoice(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => typeof window === 'undefined' || readStored());
  const choose = useCallback((next: boolean) => {
    setOn(next);
    try {
      localStorage.setItem(FALLBACK_STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // Storage blocked: the choice just won't persist.
    }
  }, []);
  return [on, choose];
}
