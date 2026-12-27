import type { ApiErrorBody, VoiceLanguage } from '@ai-chatbot/shared';
import { API_URL, ApiError, apiFetch } from '@/libs/api';
import { fetchWithRefresh } from '@/libs/chatTransport';

/** The words of a recording; `language` is only a hint. */
export const transcribe = async (
  recording: Blob,
  language: VoiceLanguage,
  signal: AbortSignal,
): Promise<string> =>
  (
    await apiFetch<{ text: string }>(`/voice/transcriptions?language=${language}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: recording,
      signal,
    })
  ).text;

/** `text` read out, as a sound file. */
export async function getSpeech(
  text: string,
  language: VoiceLanguage,
  signal: AbortSignal,
): Promise<Blob> {
  const res = await fetchWithRefresh(`${API_URL}/voice/speech`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language }),
    signal,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body);
  }
  return res.blob();
}
