'use client';

import { useEffect, useSyncExternalStore } from 'react';

// The project of the conversation on screen. `/c/<id>` does not tell, but the sidebar
// selects its "Project" row there and leaving a deleted conversation leads back to it.
let openId: string | null = null;
const listeners = new Set<() => void>();

function set(id: string | null): void {
  openId = id;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For the chat on screen: `id` is its project, null for none. */
export function useMarkOpenProject(id: string | null): void {
  useEffect(() => {
    if (id === null) return;
    set(id);
    return () => set(null);
  }, [id]);
}

export function useOpenProject(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => openId,
    () => null,
  );
}

/** Where the conversation on screen belongs: its project page, or a new chat. */
export function openProjectPath(): string {
  return openId === null ? '/' : `/projects/${openId}`;
}
