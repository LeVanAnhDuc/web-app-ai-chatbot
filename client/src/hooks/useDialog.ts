'use client';

import { useRef, useState } from 'react';

/**
 * Which dialog is mounted, if any. Radix gives the focus back only to a trigger of its own,
 * so `close` returns it to the element that opened the dialog.
 */
export function useDialog<T extends string = 'open'>() {
  const [shown, setShown] = useState<T | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  return {
    shown,
    open(which: T, from: HTMLElement | null) {
      opener.current = from;
      setShown(which);
    },
    close() {
      setShown(null);
      requestAnimationFrame(() => opener.current?.focus());
    },
  };
}
