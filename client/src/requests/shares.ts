import type { SharedContent, ShareInfo, ShareRequest } from '@ai-chatbot/shared';
import { API_URL, ApiError, apiFetch } from '@/libs/api';

const ofChat = (id: string) => `/conversations/${encodeURIComponent(id)}/shares`;

/** The links that are on: of the account, or of one conversation. */
export const getShares = async (conversationId?: string): Promise<ShareInfo[]> =>
  (
    await apiFetch<{ items: ShareInfo[] }>(
      conversationId === undefined ? '/shares' : ofChat(conversationId),
    )
  ).items;

/** Makes the link, or puts what there is now behind the one that is on. */
export const postShare = (conversationId: string, body: ShareRequest): Promise<ShareInfo> =>
  apiFetch(ofChat(conversationId), { method: 'POST', body: JSON.stringify(body) });

export const deleteShare = (id: string): Promise<void> =>
  apiFetch(`/shares/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Without a session: what a link shows. */
export const getShared = (token: string): Promise<SharedContent> =>
  apiFetch(`/shared/${encodeURIComponent(token)}`);

export const sharedFileUrl = (token: string, id: string) =>
  `${API_URL}/shared/${encodeURIComponent(token)}/files/${encodeURIComponent(id)}`;

export async function getSharedFile(token: string, id: string): Promise<Blob> {
  const res = await fetch(sharedFileUrl(token, id));
  if (!res.ok) throw new ApiError(res.status, null);
  return res.blob();
}
