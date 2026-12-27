'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const FEEDBACK_MS = 2000;

/** Copies text to the clipboard and reports `copied` for a moment. A blocked clipboard is silent. */
export function useCopy(): { copied: boolean; copy: (text: string) => void } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback((text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
      })
      .catch(() => undefined);
  }, []);

  return { copied, copy };
}
