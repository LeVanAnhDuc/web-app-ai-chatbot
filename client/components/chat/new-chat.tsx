'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useNewChatNonce } from '@/lib/new-chat';
import { SyncedChatView } from './synced-chat-view';

/** One fresh conversation id per mount; the conversation is created by the first send. */
function FreshChat() {
  const [id] = useState(() => crypto.randomUUID());
  return (
    <SyncedChatView
      id={id}
      initialMessages={[]}
      initialOlderCursor={null}
      initialTitle={null}
      isNew
    />
  );
}

/**
 * `/`. Remounts the chat whenever a "new chat" entry point bumps the nonce (see
 * lib/new-chat.ts). If this page gets mounted while the address bar says /c/<id> — a
 * back/forward step onto an entry that `replaceState` rewrote after a first send, where
 * Next restores the `/` tree — it hands over to the real /c/<id> page instead of
 * showing an empty chat under another chat's URL.
 */
export function NewChat() {
  const nonce = useNewChatNonce();
  const router = useRouter();

  useEffect(() => {
    function handOver() {
      const { pathname, search } = window.location;
      if (pathname.startsWith('/c/')) router.replace(pathname + search);
    }
    handOver();
    // A fragment link (a footnote `#`) fires popstate too, but it moves within the page
    // that is already shown: only a step onto another entry may hand over. Skip only when
    // path + search are unchanged since the last check AND the hash differs.
    let lastPath = window.location.pathname + window.location.search;
    let lastHash = window.location.hash;
    // Back/forward onto a rewritten entry while this page is already mounted: Next
    // restores the `/` tree onto the same instance, so no remount happens. Defer so
    // Next's own popstate handling has run before the URL is read.
    let timer: ReturnType<typeof setTimeout> | undefined;
    function onPopState() {
      clearTimeout(timer);
      const path = window.location.pathname + window.location.search;
      const hash = window.location.hash;
      const hashOnly = path === lastPath && hash !== lastHash;
      lastPath = path;
      lastHash = hash;
      if (hashOnly) return;
      timer = setTimeout(handOver, 0);
    }
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      clearTimeout(timer);
    };
  }, [router]);

  return <FreshChat key={nonce} />;
}
