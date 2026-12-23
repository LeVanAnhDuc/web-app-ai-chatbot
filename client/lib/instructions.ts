'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { apiFetch } from './api';
import { isSigningOut } from './conversations';

const instructionsKey = ['instructions'] as const;
const PATH = '/settings/instructions';

export function useInstructions() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: instructionsKey,
    queryFn: () => apiFetch<{ instructions: string }>(PATH).then((res) => res.instructions),
    enabled: !isSigningOut(qc),
  });
}

/** Throws `ApiError`. */
export function useSaveInstructions(): (text: string) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (text) => {
      const res = await apiFetch<{ instructions: string }>(PATH, {
        method: 'PUT',
        body: JSON.stringify({ instructions: text }),
      });
      await qc.cancelQueries({ queryKey: instructionsKey });
      qc.setQueryData(instructionsKey, res.instructions);
    },
    [qc],
  );
}
