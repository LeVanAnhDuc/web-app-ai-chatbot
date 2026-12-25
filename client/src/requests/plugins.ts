import type {
  AuthCallbackResult,
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
  InstallResult,
  ToolRule,
} from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export const getCatalog = (): Promise<CatalogPlugin[]> =>
  apiFetch<{ plugins: CatalogPlugin[] }>('/plugins/catalog').then((res) => res.plugins);

export const getInstalledPlugins = (): Promise<InstalledPlugin[]> =>
  apiFetch<{ plugins: InstalledPlugin[] }>('/plugins').then((res) => res.plugins);

export const getPlugin = (id: string): Promise<InstalledPluginDetail> =>
  apiFetch<{ plugin: InstalledPluginDetail }>(`/plugins/${encodeURIComponent(id)}`).then(
    (res) => res.plugin,
  );

/** An app to install: one of the marketplace, or any other by its MCP address. */
export type NewPlugin = { catalogId: string } | { name: string; url: string };

export const postPlugin = (app: NewPlugin): Promise<InstallResult> =>
  apiFetch('/plugins', { method: 'POST', body: JSON.stringify(app) });

/** Starts a new login; the answer says where the browser goes for it. */
export const postConnect = (id: string): Promise<InstallResult> =>
  apiFetch(`/plugins/${id}/connect`, { method: 'POST' });

export const deleteConnection = (id: string) =>
  apiFetch(`/plugins/${id}/connection`, { method: 'DELETE' });

/** What an app put in the address of the callback page. */
export interface AuthCallbackInput {
  state: string;
  code?: string;
  iss?: string;
  error?: string;
}

export const postAuthCallback = (input: AuthCallbackInput): Promise<AuthCallbackResult> =>
  apiFetch('/plugins/oauth/callback', { method: 'POST', body: JSON.stringify(input) });

export const putToolRule = (id: string, tool: string, rule: ToolRule) =>
  apiFetch(`/plugins/${id}/tools/${encodeURIComponent(tool)}`, {
    method: 'PUT',
    body: JSON.stringify({ rule }),
  });

export const patchPlugin = (id: string, enabled: boolean): Promise<InstalledPlugin> =>
  apiFetch<{ plugin: InstalledPlugin }>(`/plugins/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  }).then((res) => res.plugin);

export const deletePlugin = (id: string) => apiFetch(`/plugins/${id}`, { method: 'DELETE' });
