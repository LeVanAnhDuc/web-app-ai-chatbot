import {
  LIST_DEFAULT,
  type AttachmentInfo,
  type FileVersion,
  type FileVersions,
  type StoredFilePage,
} from '@ai-chatbot/shared';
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

export async function getFileContent(id: string): Promise<Blob> {
  const res = await fetchWithRefresh(`${API_URL}${pathOf(id)}/content`, {
    credentials: 'include',
  });
  if (!res.ok) throw new ApiError(res.status, null);
  return res.blob();
}

export const getFileText = async (id: string): Promise<string> =>
  (await apiFetch<{ text: string }>(`${pathOf(id)}/text`)).text;

export const getFileVersions = (id: string): Promise<FileVersions> =>
  apiFetch(`${pathOf(id)}/versions`);

/** Stores `file` as the version after `baseId`, which has to be the newest. */
export const saveFileVersion = (baseId: string, file: Blob): Promise<FileVersion> =>
  apiFetch(`${pathOf(baseId)}/versions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });

/** The files the account has sent, newest first. */
export function getStoredFiles(cursor: string | null): Promise<StoredFilePage> {
  const qs = new URLSearchParams({ limit: String(LIST_DEFAULT) });
  if (cursor) qs.set('cursor', cursor);
  return apiFetch<StoredFilePage>(`/files?${qs.toString()}`);
}

/** Deletes a file that was sent; its message stays. */
export const deleteStoredFile = (id: string): Promise<void> =>
  apiFetch(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
