'use client';

import { useState } from 'react';
import { useNewChatNonce } from '@/lib/new-chat';
import { useChatHandOver } from '@/lib/use-chat-hand-over';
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
 * lib/new-chat.ts).
 */
export function NewChat() {
  const nonce = useNewChatNonce();
  useChatHandOver();
  return <FreshChat key={nonce} />;
}
