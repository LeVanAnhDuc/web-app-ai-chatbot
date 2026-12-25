'use client';

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  normalizeTitle,
  TITLE_EDIT_MAX,
  titleLength,
  type ConversationSummary,
} from '@ai-chatbot/shared';
import { conversationsKey } from '@/constants/queryKeys';
import { deleteConversation, patchConversation } from '@/requests/conversations';
import { ApiError } from '@/libs/api';
import { stopChat } from '@/libs/chatStops';
import { removeConversation, renameInCache } from './useConversations';
import { apiErrorKey, errorKey } from '@/libs/errorMessage';
import { openProjectPath } from './useOpenProject';
import { startNewChat } from './useNewChat';
import { isSigningOut } from '@/libs/signingOut';
import { useConversationTitle } from './useConversationTitle';

/** The server also caps code points (VARCHAR(100)), a different count from graphemes. */
function codePoints(s: string): number {
  return Array.from(s).length;
}

/** Latest rename request number per conversation id. */
const renameSeq = new Map<string, number>();

/** Rename in place: optimistic in the list and the top bar, rolled back with a toast on failure. */
export function useRenameConversation(item: ConversationSummary): (raw: string) => Promise<void> {
  const t = useTranslations();
  const qc = useQueryClient();
  const [, setTopBarTitle] = useConversationTitle(item.id, item.title);
  const router = useRouter();
  const pathname = usePathname();

  return async (raw) => {
    const next = normalizeTitle(raw);
    if (next === '' || next === item.title) return;
    // Mirror the server's two limits so an over-long title never leaves the client.
    if (titleLength(next) > TITLE_EDIT_MAX || codePoints(next) > TITLE_EDIT_MAX) {
      toast.error(t(errorKey('TITLE_TOO_LONG')));
      return;
    }
    const old = item.title;
    // Numbered before any await: the latest user action wins, whatever order answers arrive in.
    const seq = (renameSeq.get(item.id) ?? 0) + 1;
    renameSeq.set(item.id, seq);
    const isLatest = () => renameSeq.get(item.id) === seq;
    // A list fetch already in flight would land after the write below with the old title
    // and nothing would repair it: cancel it first (the write then goes on top of the
    // restored state).
    await qc.cancelQueries({ queryKey: conversationsKey });
    renameInCache(qc, item.id, next);
    setTopBarTitle(next);
    try {
      const res = await patchConversation(item.id, next);
      // The server is the authority on the stored text; written again even when equal, in
      // case a refetch overwrote the optimistic title meanwhile.
      if (isLatest()) {
        const stored = res?.conversation?.title ?? next;
        renameInCache(qc, item.id, stored);
        setTopBarTitle(stored);
      }
    } catch (err) {
      const gone = err instanceof ApiError && err.status === 404;
      // A stale failure must not overwrite a newer title.
      if (isLatest()) {
        renameInCache(qc, item.id, old);
        setTopBarTitle(old);
      }
      if (gone) {
        removeConversation(qc, item.id);
        if (pathname === `/c/${item.id}`) {
          startNewChat();
          router.replace(openProjectPath());
        }
      }
      const field = err instanceof ApiError ? err.body?.fields?.title : undefined;
      toast.error(t(field ? errorKey(field) : apiErrorKey(err)));
    } finally {
      // Server truth, fetched after the PATCH settled: a refetch that cancelQueries
      // cancelled is retried, and one that raced the PATCH with the old title is replaced.
      // Only the latest rename asks: an older one settling would race the newer PATCH.
      if (isLatest()) refreshList(qc);
    }
  };
}

function refreshList(qc: QueryClient): void {
  if (!isSigningOut(qc)) void qc.invalidateQueries({ queryKey: conversationsKey });
}

/**
 * Delete after the user confirmed. Resolves true when the conversation is gone (a 404 means
 * it already was), false when it failed and a toast says why.
 */
export function useDeleteConversation(): (item: ConversationSummary) => Promise<boolean> {
  const t = useTranslations();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();

  return async (item) => {
    const isOpen = pathname === `/c/${item.id}`;
    try {
      // Stop the open, streaming conversation first: its abort is then expected, and no
      // late error can appear after the conversation is gone.
      if (isOpen) await stopChat(item.id).catch(() => undefined);
      try {
        await deleteConversation(item.id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
    } catch (err) {
      toast.error(t(apiErrorKey(err)));
      refreshList(qc);
      return false;
    }
    // A list refetch started by the stream ending could still land and bring the row back.
    await qc.cancelQueries({ queryKey: conversationsKey });
    removeConversation(qc, item.id);
    refreshList(qc);
    if (isOpen) {
      startNewChat();
      router.replace(openProjectPath());
    }
    return true;
  };
}
