import type { ChatMessage } from '@/lib/chat-transport';

/** The text of a message: its text parts joined (reasoning/tool parts never reach the client). */
export function messageText(message: ChatMessage): string {
  return message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
}
