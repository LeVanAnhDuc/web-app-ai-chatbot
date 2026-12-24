'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { ModelLimitRow, ProviderQuota } from '@ai-chatbot/shared';
import { ApiError, apiFetch } from './api';
import { isSigningOut } from './conversations';
import { apiErrorKey, errorKey } from './error-message';

/** Every admin query starts with this. */
const adminKey = ['admin'] as const;
const providersKey = [...adminKey, 'providers'] as const;
const limitsKey = [...adminKey, 'limits'] as const;

export interface AdminLimits {
  limits: ModelLimitRow[];
  customAccounts: number;
}

/** Admin routes answer 404 to anyone who is not an admin, so it means the role is gone. */
export function isAccessLost(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/** What to say when a limit was not saved: the field's own complaint when there is one. */
export function limitErrorKey(error: unknown): `errors.${string}` {
  const field = error instanceof ApiError && Object.values(error.body?.fields ?? {})[0];
  return field ? errorKey(field) : apiErrorKey(error);
}

export function useProviderQuotas() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: providersKey,
    queryFn: () =>
      apiFetch<{ providers: ProviderQuota[] }>('/admin/providers').then((res) => res.providers),
    enabled: !isSigningOut(qc),
  });
}

export function useAdminLimits() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: limitsKey,
    queryFn: () => apiFetch<AdminLimits>('/admin/limits'),
    enabled: !isSigningOut(qc),
  });
}

/**
 * A write to an admin route. On a 404 the queries are asked again, and their own 404 is what
 * puts the "no longer an admin" message on screen. Throws `ApiError`.
 */
async function adminPut(qc: QueryClient, path: string, body: unknown): Promise<void> {
  try {
    await apiFetch(path, { method: 'PUT', body: JSON.stringify(body) });
  } catch (err) {
    if (isAccessLost(err)) await qc.invalidateQueries({ queryKey: adminKey });
    throw err;
  }
}

export interface KeyLimit {
  requestsPerDay: number | null;
  tokensPerDay: number | null;
}

/** Sets the limit of a provider's key for one model, then reads the numbers again. */
export function useSaveProviderLimit(): (modelId: string, limit: KeyLimit) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (modelId, limit) => {
      await adminPut(qc, `/admin/provider-limits/${encodeURIComponent(modelId)}`, limit);
      await qc.invalidateQueries({ queryKey: providersKey });
    },
    [qc],
  );
}

export type LimitChange = Pick<ModelLimitRow, 'modelId' | 'dailyTokens'>;

/** Saves default limits; a model not named keeps its limit, null removes one. */
export function useSaveAdminLimits(): (changes: LimitChange[]) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (changes) => {
      await adminPut(qc, '/admin/limits', { limits: changes });
      // A list requested before the change must not land on top of it.
      await qc.cancelQueries({ queryKey: limitsKey });
      qc.setQueryData<AdminLimits>(
        limitsKey,
        (old) =>
          old && {
            ...old,
            limits: old.limits.map((row) => {
              const change = changes.find((c) => c.modelId === row.modelId);
              return change ? { ...row, dailyTokens: change.dailyTokens } : row;
            }),
          },
      );
    },
    [qc],
  );
}
