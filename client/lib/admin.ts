'use client';

import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type {
  AdminUserDetail,
  AdminUserPage,
  ModelLimitRow,
  ProviderQuota,
  UserRole,
} from '@ai-chatbot/shared';
import { ApiError, apiFetch } from './api';
import { isSigningOut } from './conversations';
import { apiErrorKey, errorKey } from './error-message';

/** Every admin query starts with this. */
const adminKey = ['admin'] as const;
const providersKey = [...adminKey, 'providers'] as const;
const limitsKey = [...adminKey, 'limits'] as const;
const usersKey = [...adminKey, 'users'] as const;
/** An id may come from the URL in capitals. */
const accountKey = (id: string) => [...adminKey, 'account', id.toLowerCase()] as const;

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

/** `rows` with the changed limits in place. */
function withLimits<T extends LimitChange>(rows: T[], changes: LimitChange[]): T[] {
  return rows.map((row) => {
    const change = changes.find((c) => c.modelId === row.modelId);
    return change ? { ...row, dailyTokens: change.dailyTokens } : row;
  });
}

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
        (old) => old && { ...old, limits: withLimits(old.limits, changes) },
      );
    },
    [qc],
  );
}

export interface UsersQuery {
  q: string;
  page: number;
  size: number;
}

/** One page of accounts. While the next one loads the data is still the page before it. */
export function useAdminUsers({ q, page, size }: UsersQuery) {
  const qc = useQueryClient();
  const text = q.trim();
  return useQuery({
    queryKey: [...usersKey, text, page, size],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), size: String(size) });
      if (text) params.set('q', text);
      const found = await apiFetch<AdminUserPage>(`/admin/users?${params.toString()}`);
      // With what was asked, so that data kept on screen can still say what it is.
      return { ...found, q: text, page, size };
    },
    placeholderData: keepPreviousData,
    enabled: !isSigningOut(qc),
  });
}

export function useAdminUser(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: accountKey(id),
    queryFn: () => apiFetch<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`),
    enabled: !isSigningOut(qc),
    // The default limits it shows may just have been changed on another page.
    refetchOnMount: 'always',
  });
}

/** Shows a saved change of an account at once, then reads the account again. */
async function accountSaved(
  qc: QueryClient,
  id: string,
  change: (old: AdminUserDetail) => AdminUserDetail,
): Promise<void> {
  // An account requested before the change must not land on top of it.
  await qc.cancelQueries({ queryKey: accountKey(id) });
  qc.setQueryData<AdminUserDetail>(accountKey(id), (old) => old && change(old));
  void qc.invalidateQueries({ queryKey: accountKey(id) });
}

/** Saves an account's own limits; a model not named keeps its limit, null removes one. */
export function useSaveUserLimits(id: string): (changes: LimitChange[]) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (changes) => {
      await adminPut(qc, `/admin/users/${encodeURIComponent(id)}/limits`, { limits: changes });
      await accountSaved(qc, id, (old) => {
        const limits = withLimits(old.limits, changes);
        const models = old.today.models.map((model) => {
          const row = limits.find((l) => l.modelId === model.modelId);
          return row ? { ...model, limit: row.dailyTokens ?? row.defaultTokens } : model;
        });
        return { ...old, limits, today: { ...old.today, models } };
      });
      // It counts the accounts with limits of their own.
      void qc.invalidateQueries({ queryKey: limitsKey });
    },
    [qc, id],
  );
}

export function useSaveUserRole(id: string): (role: UserRole) => Promise<void> {
  const qc = useQueryClient();
  return useCallback(
    async (role) => {
      await adminPut(qc, `/admin/users/${encodeURIComponent(id)}/role`, { role });
      await accountSaved(qc, id, (old) => ({ ...old, user: { ...old.user, role } }));
      void qc.invalidateQueries({ queryKey: usersKey });
    },
    [qc, id],
  );
}
