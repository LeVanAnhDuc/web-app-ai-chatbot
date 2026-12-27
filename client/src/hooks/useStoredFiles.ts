'use client';

import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { StoredFilePage } from '@ai-chatbot/shared';
import { fileContentKey, fileTextKey, storedFilesKey } from '@/constants/queryKeys';
import { ApiError } from '@/libs/api';
import { isSigningOut } from '@/libs/signingOut';
import { deleteStoredFile, getStoredFiles } from '@/requests/attachments';

/** The files the account has sent, newest first. */
export function useStoredFiles() {
  const qc = useQueryClient();
  return useInfiniteQuery({
    queryKey: storedFilesKey,
    queryFn: ({ pageParam }) => getStoredFiles(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    // Files are sent elsewhere in the app, so what was loaded before may be old.
    staleTime: 0,
    enabled: !isSigningOut(qc),
  });
}

/** Deletes a file for good; one that is already gone counts too. Throws `ApiError`. */
export function useDeleteStoredFile(): (id: string) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (id) => {
      try {
        await deleteStoredFile(id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      await qc.cancelQueries({ queryKey: storedFilesKey });
      qc.setQueryData<InfiniteData<StoredFilePage>>(
        storedFilesKey,
        (old) =>
          old && {
            ...old,
            pages: old.pages.map((p) => ({ ...p, items: p.items.filter((f) => f.id !== id) })),
          },
      );
      qc.removeQueries({ queryKey: fileContentKey(id) });
      qc.removeQueries({ queryKey: fileTextKey(id) });
      void qc.invalidateQueries({ queryKey: storedFilesKey });
    },
    [qc],
  );
}
