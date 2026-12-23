'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

// Titles set at runtime (first message of a new chat now, rename in part 3), shared by
// everything that shows the same conversation: top bar, sidebar, page. Ids without an
// entry fall back to the title the page was rendered with.
const titles = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function useConversationTitle(
  id: string,
  initial: string | null,
): [string | null, (title: string | null) => void] {
  // Per consumer, not per id: each caller passes a different server title (page vs list),
  // so only a change in THIS caller's own value means the server has something newer. A first
  // mount counts as seen and never overwrites a stored title.
  const seen = useRef(initial);
  useEffect(() => {
    if (seen.current === initial) return;
    seen.current = initial;
    if (initial !== null) {
      titles.set(id, initial);
      notify();
    }
  }, [id, initial]);
  const title = useSyncExternalStore(
    subscribe,
    () => titles.get(id) ?? initial,
    () => initial,
  );
  const setTitle = useCallback(
    // null forgets a title that was set too early (the first message was refused).
    (next: string | null) => {
      if (next === null) titles.delete(id);
      else titles.set(id, next);
      notify();
    },
    [id],
  );
  return [title, setTitle];
}
