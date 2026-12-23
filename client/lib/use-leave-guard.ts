'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

/**
 * Asks before unsaved work is lost, however the page is left: a link, the back button, or
 * closing the tab. `asking` drives the dialog; `leave` carries on with what was stopped.
 *
 * The App Router has no hook for this. Links are caught on `window` in the capture phase,
 * before React and next/link see the click, so no link has to know about it. The browser
 * cannot refuse "back", so an extra entry for this same page is pushed while there is unsaved
 * work: the first press only takes that entry off, and the dialog decides about the rest.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const resume = useRef<(() => void) | null>(null);
  const armed = useRef(false);
  const leaving = useRef(false);

  const arm = () => {
    armed.current = true;
    window.history.pushState(null, '', window.location.href);
  };

  const ask = (next: () => void) => {
    resume.current = next;
    setAsking(true);
  };

  const onClick = useEffectEvent((e: MouseEvent) => {
    if (!dirty || leaving.current) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!link || (link.target && link.target !== '_self')) return;
    if (link.origin !== window.location.origin) return;
    e.preventDefault();
    e.stopPropagation();
    const href = link.pathname + link.search;
    ask(() => {
      // Click it again so its own handlers run; one that sat in a closed menu is gone.
      if (link.isConnected) link.click();
      else router.push(href);
    });
  });

  const onPopState = useEffectEvent(() => {
    if (!armed.current || leaving.current) return;
    armed.current = false;
    // Saved meanwhile: the extra entry must not cost a second press.
    if (dirty) ask(() => window.history.back());
    else window.history.back();
  });

  const onBeforeUnload = useEffectEvent((e: BeforeUnloadEvent) => {
    if (dirty && !leaving.current) e.preventDefault();
  });

  useEffect(() => {
    const click = (e: MouseEvent) => onClick(e);
    const popState = () => onPopState();
    const beforeUnload = (e: BeforeUnloadEvent) => onBeforeUnload(e);
    window.addEventListener('click', click, true);
    window.addEventListener('popstate', popState);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('click', click, true);
      window.removeEventListener('popstate', popState);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);

  useEffect(() => {
    if (dirty && !armed.current) arm();
  }, [dirty]);

  return {
    asking,
    stay() {
      setAsking(false);
      resume.current = null;
      if (!armed.current) arm();
    },
    leave() {
      setAsking(false);
      leaving.current = true;
      resume.current?.();
    },
  };
}
