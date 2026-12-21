'use client';

import { useSyncExternalStore } from 'react';

// After the first send of a new chat the URL is /c/<id> but the router tree is still the
// `/` page (history.replaceState does not navigate), so a later <Link href="/"> keeps the
// mounted NewChat — same uuid, same messages. Every "new chat" entry point bumps this
// nonce; NewChat keys its ChatView on it, so the click always yields a fresh chat.
let nonce = 0;
const listeners = new Set<() => void>();

export function startNewChat(): void {
  nonce += 1;
  listeners.forEach((listener) => listener());
}

export function getNewChatNonce(): number {
  return nonce;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNewChatNonce(): number {
  return useSyncExternalStore(subscribe, getNewChatNonce, () => 0);
}
