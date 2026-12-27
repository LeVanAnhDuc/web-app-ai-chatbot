import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { pageDraftsPrefix } from '@/constants/queryKeys';

/** Asks before the tab goes while code of a page is changed and not saved, in any conversation. */
export function useAskBeforeUnload(): void {
  const qc = useQueryClient();
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      const all = qc.getQueriesData<{ base: string; code: string }[]>({
        queryKey: pageDraftsPrefix,
      });
      if (all.some(([, drafts]) => drafts?.some((d) => d.code !== d.base))) e.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [qc]);
}
