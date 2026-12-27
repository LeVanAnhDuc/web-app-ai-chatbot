import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NewPageEdit, PageEdit } from '@ai-chatbot/shared';
import { pageEditsKey } from '@/constants/queryKeys';
import { isSigningOut } from '@/libs/signingOut';
import { getPageEdits, postPageEdit } from '@/requests/pageEdits';

const NONE: PageEdit[] = [];

/** The versions of pages the user wrote. `wanted`: the conversation is stored and has pages. */
export function usePageEdits(conversationId: string, wanted: boolean) {
  const qc = useQueryClient();
  const queryKey = pageEditsKey(conversationId);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: () => getPageEdits(conversationId),
    enabled: wanted && !isSigningOut(qc),
  });
  return {
    edits: data ?? NONE,
    /** Not known yet: a version saved now could hide one that is there. */
    loading: isPending || isError,
    failed: isError,
    retry: () => void refetch(),
    /** Throws `ApiError`. */
    save: async (edit: NewPageEdit): Promise<PageEdit> => {
      const saved = await postPageEdit(conversationId, edit);
      await qc.cancelQueries({ queryKey });
      qc.setQueryData<PageEdit[]>(queryKey, (old) => [...(old ?? []), saved]);
      return saved;
    },
  };
}
