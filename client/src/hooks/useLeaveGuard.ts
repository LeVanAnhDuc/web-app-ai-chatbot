'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

/** Key in `history.state`: the page's own entry is the "base", the extra one the "guard". */
const MARK = 'leaveGuard';
type Mark = 'base' | 'guard';

function currentMark(): Mark | undefined {
  return (window.history.state as Record<string, Mark> | null)?.[MARK];
}

/** How long a confirmed leave may take to start before it counts as failed. */
const LEAVE_MS = 1000;

/** Changes the URL of the current entry without a navigation, keeping the guard's mark. */
export function replaceUrl(url: string): void {
  const mark = currentMark();
  // Without the router's own keys on purpose: next/navigation adds them, and follows the URL.
  window.history.replaceState(mark ? { [MARK]: mark } : null, '', url);
}

/**
 * Adds a history entry for this same page. On top of a guard it is one more guard, so that
 * coming off it goes back past all of them to the base.
 */
export function pushUrl(url: string): void {
  window.history.pushState(currentMark() === 'guard' ? { [MARK]: 'guard' } : null, '', url);
}

/**
 * Asks before unsaved work is lost, however the page is left: a link, the back button, or
 * closing the tab. `asking` drives the dialog; `leave` carries on with what was stopped.
 *
 * The App Router has no hook for this. Links are caught on `window` in the capture phase,
 * before React and next/link see the click, so no link has to know about it. The browser
 * cannot refuse "back", so while there is unsaved work an extra "guard" entry for this same
 * page sits on top of its own ("base") entry. Back lands on the base, which puts the guard
 * back at once and asks. The guard is taken off when the work is saved or reverted, and
 * before a confirmed link is followed, so it never costs a press on back later.
 */
export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const resume = useRef<(() => void) | null>(null);
  // The guard entry is under us. A ref beside the mark, because a navigation to this same
  // page rewrites the state of the current entry.
  const armed = useRef(false);
  // Set while going back to the base; holds what to do there.
  const takingOff = useRef<{ then?: () => void } | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);

  function arm() {
    armed.current = true;
    // A copy of the whole state: with the router's keys in it this is no URL change to it.
    const state = window.history.state as object | null;
    window.history.replaceState({ ...state, [MARK]: 'base' }, '');
    window.history.pushState({ ...state, [MARK]: 'guard' }, '', window.location.href);
  }

  function takeOff(then?: () => void) {
    takingOff.current = { then };
    window.history.back();
  }

  function ask(next: () => void) {
    resume.current = next;
    setAsking(true);
  }

  /** Lets the confirmed leave through; if it leads nowhere, the guard works again. */
  function startLeaving() {
    if (leaving.current) clearTimeout(leaving.current);
    leaving.current = setTimeout(() => (leaving.current = null), LEAVE_MS);
  }

  const onClick = useEffectEvent((e: MouseEvent) => {
    if (!dirty || leaving.current) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!link || (link.target && link.target !== '_self')) return;
    // A link to this page (another tab of it) keeps the component, and the text with it.
    if (link.origin !== window.location.origin || link.pathname === window.location.pathname) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const href = link.pathname + link.search;
    ask(() => {
      const follow = () => {
        startLeaving();
        // Click it again so its own handlers run; one that sat in a closed menu is gone.
        if (link.isConnected) link.click();
        else router.push(href);
      };
      if (armed.current) takeOff(follow);
      else follow();
    });
  });

  const onPopState = useEffectEvent(() => {
    const mark = currentMark();
    if (takingOff.current) {
      // A link to this same page may have put another entry on top of the guard.
      if (mark === 'guard') {
        window.history.back();
        return;
      }
      const { then } = takingOff.current;
      takingOff.current = null;
      armed.current = false;
      if (then) then();
      // Edited again while the guard was coming off.
      else if (dirty) arm();
      return;
    }
    armed.current = mark === 'guard';
    if (leaving.current) return;
    if (mark === 'base' && dirty) {
      arm();
      // Past the guard and the base.
      ask(() => {
        startLeaving();
        window.history.go(-2);
      });
    } else if (mark === 'guard' && !dirty) {
      // "Forward" onto a guard that was taken off: nothing lies beyond it.
      takeOff();
    }
  });

  const onBeforeUnload = useEffectEvent((e: BeforeUnloadEvent) => {
    if (dirty && !leaving.current) e.preventDefault();
  });

  // A confirmed leave that led nowhere has taken the guard off. It returns with the next sign
  // of use, not on a timer: a slow navigation must not find a new entry in its way.
  const onUse = useEffectEvent(() => {
    if (dirty && !armed.current && !takingOff.current && !leaving.current) arm();
  });

  useEffect(() => {
    const click = (e: MouseEvent) => onClick(e);
    const popState = () => onPopState();
    const beforeUnload = (e: BeforeUnloadEvent) => onBeforeUnload(e);
    const use = () => onUse();
    window.addEventListener('click', click, true);
    window.addEventListener('popstate', popState);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('input', use, true);
    window.addEventListener('pointerdown', use, true);
    return () => {
      window.removeEventListener('click', click, true);
      window.removeEventListener('popstate', popState);
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('input', use, true);
      window.removeEventListener('pointerdown', use, true);
    };
  }, []);

  useEffect(() => {
    // Already on the way back to the base: onPopState looks at `dirty` when it gets there.
    if (takingOff.current) return;
    if (dirty) {
      if (!armed.current) arm();
    } else if (armed.current || currentMark() === 'guard') {
      // The second case is a reload, or "back" from another page, on a guard left behind.
      takeOff();
    }
  }, [dirty]);

  return {
    asking,
    stay() {
      setAsking(false);
      resume.current = null;
    },
    leave() {
      setAsking(false);
      resume.current?.();
      resume.current = null;
    },
  };
}
