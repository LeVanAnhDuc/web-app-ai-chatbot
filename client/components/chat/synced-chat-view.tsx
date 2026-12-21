'use client';

import { useConversationSync } from '@/lib/conversations';
import { ChatView, type ChatViewProps } from './chat-view';

/** ChatView wired to the sidebar list. A client component so server pages can render it. */
export function SyncedChatView(
  props: Omit<ChatViewProps, 'onConversationActivity' | 'onStreamEnd'>,
) {
  const sync = useConversationSync();
  return <ChatView {...props} {...sync} />;
}
