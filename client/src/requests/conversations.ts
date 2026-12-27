import { LIST_DEFAULT, type ConversationPage, type ConversationSummary } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';
import type { ChatMessage } from '@/libs/chatTransport';

/** A run of messages, oldest first; `olderCursor` is null when none are older. */
export interface MessagePage {
  messages: ChatMessage[];
  olderCursor: string | null;
}

/** What is stored of one conversation. */
export interface StoredConversation extends MessagePage {
  aroundFound?: boolean;
  /** Ids of the apps switched off in it. */
  pluginsOff?: string[];
  /** Whether the AI may search the web in it. */
  webSearch?: boolean;
}

/** The conversations outside every project, or those of one. */
export function getConversations(
  projectId: string | null,
  cursor: string | null,
): Promise<ConversationPage> {
  const qs = new URLSearchParams({ limit: String(LIST_DEFAULT) });
  if (projectId !== null) qs.set('projectId', projectId);
  if (cursor) qs.set('cursor', cursor);
  return apiFetch<ConversationPage>(`/conversations?${qs.toString()}`);
}

/** The newest messages, or with `around` the ones from that message on. */
export function getMessages(id: string, around?: string): Promise<StoredConversation> {
  const qs = around === undefined ? '' : `?${new URLSearchParams({ around })}`;
  return apiFetch(`/conversations/${encodeURIComponent(id)}${qs}`);
}

export const getOlderMessages = (id: string, cursor: string) =>
  apiFetch<MessagePage>(
    `/conversations/${encodeURIComponent(id)}/messages?${new URLSearchParams({ cursor })}`,
  );

export const patchConversation = (id: string, title: string) =>
  apiFetch<{ conversation: ConversationSummary }>(`/conversations/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });

/** Switches an app on or off in this conversation alone. Goes through also when the tab closes. */
export const putConversationPlugin = (id: string, pluginId: string, enabled: boolean) =>
  apiFetch(`/conversations/${id}/plugins/${pluginId}`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
    keepalive: true,
  });

export const deleteConversation = (id: string) =>
  apiFetch(`/conversations/${id}`, { method: 'DELETE' });
