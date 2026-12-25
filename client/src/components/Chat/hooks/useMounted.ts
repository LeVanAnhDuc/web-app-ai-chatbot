'use client';

import { useEffect, useRef, type RefObject } from 'react';

/** False once the component is gone; for work that ends after an `await`. */
export function useMounted(): RefObject<boolean> {
  const mounted = useRef(true);
  useEffect(() => {
    // StrictMode runs the cleanup once at the start: that was not a goodbye.
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
