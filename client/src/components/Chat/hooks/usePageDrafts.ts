import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { pageDraftsKey } from '@/constants/queryKeys';

/** What the user is changing in a version of a page, not saved yet. */
export interface PageDraft {
  /** The page (`Artifact.key`) and the code of the version it started from. */
  key: string;
  base: string;
  code: string;
}

const NONE: PageDraft[] = [];

/**
 * Drafts live beside what the server sent, not in the chat on screen: they are still there after
 * looking at another conversation, and go with everything else on signing out. Only closing or
 * loading the tab again loses them, which `useAskBeforeUnload` asks about.
 * They are found by the code they started from: the key of a page can change when older messages
 * are loaded.
 */
export function usePageDrafts(conversationId: string) {
  const qc = useQueryClient();
  const queryKey = pageDraftsKey(conversationId);
  const { data: drafts = NONE } = useQuery<PageDraft[]>({
    queryKey,
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return {
    drafts,
    draftOf: (base: string) => drafts.find((d) => d.base === base)?.code ?? null,
    /** Null drops the draft. */
    setDraft: (key: string, base: string, code: string | null) =>
      qc.setQueryData<PageDraft[]>(queryKey, (all = []) => [
        ...all.filter((d) => d.base !== base),
        ...(code === null ? [] : [{ key, base, code }]),
      ]),
  };
}
