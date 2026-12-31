import type {
  AdminStats,
  AdminUserDetail,
  AdminUserPage,
  ModelLimitRow,
  ModelSwitch,
  ProviderQuota,
  UserRole,
} from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export interface AdminLimits {
  limits: ModelLimitRow[];
  customAccounts: number;
}

export interface KeyLimit {
  requestsPerDay: number | null;
  tokensPerDay: number | null;
}

export type LimitChange = Pick<ModelLimitRow, 'modelId' | 'dailyTokens'>;

export interface UsersQuery {
  q: string;
  page: number;
  size: number;
}

const userPath = (id: string) => `/admin/users/${encodeURIComponent(id)}`;

const put = (path: string, body: unknown): Promise<unknown> =>
  apiFetch(path, { method: 'PUT', body: JSON.stringify(body) });

export const getAdminStats = () => apiFetch<AdminStats>('/admin/stats');

export const getProviderQuotas = (): Promise<ProviderQuota[]> =>
  apiFetch<{ providers: ProviderQuota[] }>('/admin/providers').then((res) => res.providers);

export const putProviderLimit = (modelId: string, limit: KeyLimit) =>
  put(`/admin/provider-limits/${encodeURIComponent(modelId)}`, limit);

export const getAdminModels = (): Promise<ModelSwitch[]> =>
  apiFetch<{ models: ModelSwitch[] }>('/admin/models').then((res) => res.models);

export const putModelSwitch = (modelId: string, enabled: boolean) =>
  put(`/admin/models/${encodeURIComponent(modelId)}`, { enabled });

export const getAdminLimits = () => apiFetch<AdminLimits>('/admin/limits');

export const putAdminLimits = (limits: LimitChange[]) => put('/admin/limits', { limits });

export function getAdminUsers({ q, page, size }: UsersQuery): Promise<AdminUserPage> {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  if (q) params.set('q', q);
  return apiFetch<AdminUserPage>(`/admin/users?${params.toString()}`);
}

export const getAdminUser = (id: string) => apiFetch<AdminUserDetail>(userPath(id));

export const putUserLimits = (id: string, limits: LimitChange[]) =>
  put(`${userPath(id)}/limits`, { limits });

export const putUserRole = (id: string, role: UserRole) => put(`${userPath(id)}/role`, { role });
