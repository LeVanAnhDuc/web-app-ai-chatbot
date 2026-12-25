'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { CatalogPlugin, InstalledPlugin, InstalledPluginDetail } from '@ai-chatbot/shared';
import { catalogKey, installedKey, pluginKey } from '@/constants/queryKeys';
import {
  deletePlugin,
  getCatalog,
  getInstalledPlugins,
  getPlugin,
  patchPlugin,
  postPlugin,
} from '@/requests/plugins';
import { ApiError } from '@/libs/api';
import { isSigningOut } from '@/libs/signingOut';

/** Every app of the marketplace, with whether this account has it. */
export function useCatalog() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: catalogKey,
    queryFn: getCatalog,
    enabled: !isSigningOut(qc),
  });
}

/** The account's apps by name. `enabled` lets a menu wait until it opens. */
export function useInstalledPlugins(enabled = true) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: installedKey,
    queryFn: getInstalledPlugins,
    enabled: enabled && !isSigningOut(qc),
  });
}

/** One installed app with its tools. */
export function usePlugin(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: pluginKey(id),
    queryFn: () => getPlugin(id),
    enabled: !isSigningOut(qc),
  });
}

/** Every change of the account's apps. All throw `ApiError`; the caller shows it. */
export function usePluginActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    /** What the server has now: also after a failure, which may have come after the change. */
    function refresh() {
      if (isSigningOut(qc)) return;
      void qc.invalidateQueries({ queryKey: catalogKey });
      void qc.invalidateQueries({ queryKey: installedKey });
    }

    /** Changes both loaded lists; one requested before the change must not land over it. */
    async function updateLists(
      catalogId: string | null,
      installedId: string | null,
      change: (old: InstalledPlugin[]) => InstalledPlugin[],
    ) {
      await Promise.all([
        qc.cancelQueries({ queryKey: catalogKey }),
        qc.cancelQueries({ queryKey: installedKey }),
      ]);
      qc.setQueryData<InstalledPlugin[]>(installedKey, (old) => old && change(old));
      qc.setQueryData<CatalogPlugin[]>(catalogKey, (old) =>
        old?.map((p) => (p.id === catalogId ? { ...p, installedId } : p)),
      );
      refresh();
    }

    async function show(id: string, enabled: boolean) {
      await Promise.all([
        qc.cancelQueries({ queryKey: installedKey }),
        qc.cancelQueries({ queryKey: pluginKey(id) }),
      ]);
      qc.setQueryData<InstalledPlugin[]>(installedKey, (old) =>
        old?.map((p) => (p.id === id ? { ...p, enabled } : p)),
      );
      qc.setQueryData<InstalledPluginDetail>(pluginKey(id), (old) => old && { ...old, enabled });
    }

    return {
      /** Installs an app of the marketplace; one that is already installed is returned as it is. */
      async install(catalogId: string): Promise<InstalledPlugin> {
        let plugin: InstalledPlugin;
        try {
          plugin = await postPlugin(catalogId);
        } catch (err) {
          refresh();
          throw err;
        }
        await updateLists(catalogId, plugin.id, (old) =>
          [...old.filter((p) => p.id !== plugin.id), plugin].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );
        return plugin;
      },

      /** Shows the change before the server has it, and takes it back when that fails. */
      async setEnabled(id: string, enabled: boolean): Promise<void> {
        await show(id, enabled);
        try {
          await patchPlugin(id, enabled);
        } catch (err) {
          await show(id, !enabled);
          refresh();
          if (!isSigningOut(qc)) void qc.invalidateQueries({ queryKey: pluginKey(id) });
          throw err;
        }
        // Again: a list fetched meanwhile may have brought the old state back.
        await show(id, enabled);
      },

      /** Removes an app; one that is already gone (another tab) counts as removed. */
      async remove(id: string): Promise<void> {
        try {
          await deletePlugin(id);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        }
        const catalog = qc.getQueryData<CatalogPlugin[]>(catalogKey);
        const catalogId = catalog?.find((p) => p.installedId === id)?.id ?? null;
        await updateLists(catalogId, null, (old) => old.filter((p) => p.id !== id));
        // Its page still shows it while it is being left: only the next visit asks again.
        void qc.invalidateQueries({ queryKey: pluginKey(id), refetchType: 'none' });
      },
    };
  }, [qc]);
}
