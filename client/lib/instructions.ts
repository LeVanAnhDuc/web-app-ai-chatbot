'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { instructionsKey } from '@/constants/query-keys';
import { getInstructions, putInstructions } from '@/requests/instructions';
import { isSigningOut } from './signing-out';

export function useInstructions() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: instructionsKey,
    queryFn: getInstructions,
    enabled: !isSigningOut(qc),
  });
}

/** Throws `ApiError`. */
export function useSaveInstructions(): (text: string) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (text) => {
      const stored = await putInstructions(text);
      await qc.cancelQueries({ queryKey: instructionsKey });
      qc.setQueryData(instructionsKey, stored);
    },
    [qc],
  );
}
