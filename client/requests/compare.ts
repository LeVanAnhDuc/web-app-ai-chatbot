import type { CompareRequestBody } from '@ai-chatbot/shared';
import { API_URL, apiFetch } from '@/lib/api';
import { fetchWithRefresh } from '@/lib/chat-transport';

/** The raw response: a refusal has a JSON body, an accepted question a stream of both answers. */
export const postCompare = (body: CompareRequestBody, signal: AbortSignal): Promise<Response> =>
  fetchWithRefresh(`${API_URL}/chat/compare`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

export const pickAnswer = (conversationId: string, compareId: string, messageId: string) =>
  apiFetch(
    `/conversations/${encodeURIComponent(conversationId)}/compare/${encodeURIComponent(compareId)}/pick`,
    { method: 'POST', body: JSON.stringify({ messageId }) },
  );
