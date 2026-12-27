import type { AttachmentInfo } from '@ai-chatbot/shared';
import { API_URL, ApiError, apiFetch } from '@/libs/api';
import { fetchWithRefresh } from '@/libs/chatTransport';

const pathOf = (id: string) => `/attachments/${encodeURIComponent(id)}`;

/** The file is the whole body; its name goes in a header (ADR-0027). */
export const uploadAttachment = (
  file: Blob,
  name: string,
  signal: AbortSignal,
): Promise<AttachmentInfo> =>
  apiFetch('/attachments', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(name.slice(0, 200).toWellFormed()),
    },
    body: file,
    signal,
  });

/** Drops an upload that was not sent; the server leaves one that was. */
export const removeAttachment = (id: string): Promise<void> =>
  apiFetch(pathOf(id), { method: 'DELETE' });

export async function getAttachmentImage(id: string): Promise<Blob> {
  const res = await fetchWithRefresh(`${API_URL}${pathOf(id)}/content`, {
    credentials: 'include',
  });
  if (!res.ok) throw new ApiError(res.status, null);
  return res.blob();
}
