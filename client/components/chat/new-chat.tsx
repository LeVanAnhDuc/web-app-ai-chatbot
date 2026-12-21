'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useNewChatNonce } from '@/lib/new-chat';
import { ChatView } from './chat-view';

/** One fresh conversation id per mount; the conversation is created by the first send. */
function FreshChat() {
  const [id] = useState(() => crypto.randomUUID());
  return <ChatView id={id} initialMessages={[]} initialTitle={null} isNew />;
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
    const { pathname, search } = window.location;
    if (pathname.startsWith('/c/')) router.replace(pathname + search);
  }, [router]);

  return <FreshChat key={nonce} />;
}
