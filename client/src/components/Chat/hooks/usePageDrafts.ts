import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { pageDraftsKey } from '@/constants/queryKeys';

/** What the user is changing in a version of a page, not saved yet. */
export interface PageDraft {
  /** The page (`Artifact.key`) and the code of the version it started from. */
  key: string;
  base: string;
  code: string;
}

const NONE: PageDraft[] = [];

const same = (a: PageDraft, key: string, base: string) => a.key === key && a.base === base;

/**
 * Drafts live beside what the server sent, not in the chat on screen: they are still there after
 * looking at another conversation, and go with everything else on signing out. Only closing or
 * loading the tab again loses them, so that is asked about.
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
  const unsaved = drafts.some((d) => d.code !== d.base);
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);
  return {
    drafts,
    draftOf: (key: string, base: string) => drafts.find((d) => same(d, key, base))?.code ?? null,
    /** Null drops the draft. */
    setDraft: (key: string, base: string, code: string | null) =>
      qc.setQueryData<PageDraft[]>(queryKey, (all = []) => [
        ...all.filter((d) => !same(d, key, base)),
        ...(code === null ? [] : [{ key, base, code }]),
      ]),
  };
}
