'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ShareInfo, ShareRequest } from '@ai-chatbot/shared';
import { chatSharesKey, sharesKey } from '@/constants/queryKeys';
import { ApiError } from '@/libs/api';
import { isSigningOut } from '@/libs/signingOut';
import { deleteShare, getShares, postShare } from '@/requests/shares';

/** The links that are on: of the account, or of one conversation. */
export function useShares(conversationId?: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: conversationId === undefined ? sharesKey : chatSharesKey(conversationId),
    queryFn: () => getShares(conversationId),
    // Another tab may have turned one off, and that has to be seen.
    staleTime: 0,
    enabled: !isSigningOut(qc),
  });
}

/** Both throw `ApiError`. */
export function useShareActions() {
  const qc = useQueryClient();
  return {
    async share(conversationId: string, body: ShareRequest): Promise<ShareInfo> {
      let made: ShareInfo;
      try {
        made = await postShare(conversationId, body);
      } catch (err) {
        // Turned off elsewhere: what is shown here is out of date.
        if (err instanceof ApiError && err.status === 404)
          void qc.invalidateQueries({ queryKey: sharesKey });
        throw err;
      }
      await qc.cancelQueries({ queryKey: sharesKey });
      qc.setQueryData<ShareInfo[]>(chatSharesKey(conversationId), (old = []) => [
        made,
        ...old.filter((s) => s.id !== made.id),
      ]);
      void qc.invalidateQueries({ queryKey: sharesKey });
      return made;
    },
    /** One that is already off counts too. */
    async turnOff(id: string): Promise<void> {
      try {
        await deleteShare(id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      await qc.cancelQueries({ queryKey: sharesKey });
      qc.setQueriesData<ShareInfo[]>({ queryKey: sharesKey }, (old) =>
        old?.filter((s) => s.id !== id),
      );
      void qc.invalidateQueries({ queryKey: sharesKey });
    },
  };
}
