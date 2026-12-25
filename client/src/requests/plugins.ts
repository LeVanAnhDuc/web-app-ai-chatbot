import type { CatalogPlugin, InstalledPlugin, InstalledPluginDetail } from '@ai-chatbot/shared';
import { apiFetch } from '@/libs/api';

export const getCatalog = (): Promise<CatalogPlugin[]> =>
  apiFetch<{ plugins: CatalogPlugin[] }>('/plugins/catalog').then((res) => res.plugins);

export const getInstalledPlugins = (): Promise<InstalledPlugin[]> =>
  apiFetch<{ plugins: InstalledPlugin[] }>('/plugins').then((res) => res.plugins);

export const getPlugin = (id: string): Promise<InstalledPluginDetail> =>
  apiFetch<{ plugin: InstalledPluginDetail }>(`/plugins/${encodeURIComponent(id)}`).then(
    (res) => res.plugin,
  );

export const postPlugin = (catalogId: string): Promise<InstalledPlugin> =>
  apiFetch<{ plugin: InstalledPlugin }>('/plugins', {
    method: 'POST',
    body: JSON.stringify({ catalogId }),
  }).then((res) => res.plugin);

export const patchPlugin = (id: string, enabled: boolean): Promise<InstalledPlugin> =>
  apiFetch<{ plugin: InstalledPlugin }>(`/plugins/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  }).then((res) => res.plugin);

export const deletePlugin = (id: string) => apiFetch(`/plugins/${id}`, { method: 'DELETE' });
