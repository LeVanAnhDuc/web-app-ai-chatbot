'use client';

import { useState } from 'react';
import { ChatView } from './chat-view';

/** `/`: a conversation id is minted on mount; the conversation is created by the first send. */
export function NewChat() {
  const [id] = useState(() => crypto.randomUUID());
  return <ChatView id={id} initialMessages={[]} initialTitle={null} isNew />;
}
