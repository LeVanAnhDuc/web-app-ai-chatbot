import type { SearchPage } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export function getSearchPage(
  q: string,
  cursor: string | null,
  signal: AbortSignal,
): Promise<SearchPage> {
  const qs = new URLSearchParams({ q });
  if (cursor) qs.set('cursor', cursor);
  return apiFetch<SearchPage>(`/search?${qs.toString()}`, { signal });
}
