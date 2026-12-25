'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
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

/** Switches on their way to the server, by app. */
const switching = new Map<
  string,
  {
    /** What the user chose last. */
    wanted: boolean;
    /** What the server has, as far as known. */
    stored: boolean;
    /** Settles, never rejects, once every change so far was answered. */
    settled: Promise<void>;
  }
>();

/** An answer may be older than a change that is still on its way: the change is what counts. */
function withSwitch<T extends InstalledPlugin>(plugin: T): T {
  const change = switching.get(plugin.id);
  return change ? { ...plugin, enabled: change.wanted } : plugin;
}

const isGone = (err: unknown) => err instanceof ApiError && err.status === 404;

/** Fetches again what is on screen, and the rest when it is next looked at. */
function refresh(qc: QueryClient, ...keys: (readonly string[])[]): void {
  if (isSigningOut(qc)) return;
  for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
}

/**
 * Changes both loaded lists. A list requested before the change must not land over it; one
 * that was cancelled on its first load has nothing to show, so both are fetched again.
 */
async function updateLists(
  qc: QueryClient,
  changeInstalled: (old: InstalledPlugin[]) => InstalledPlugin[],
  changeCatalog: (old: CatalogPlugin) => CatalogPlugin,
): Promise<void> {
  await Promise.all([
    qc.cancelQueries({ queryKey: catalogKey }),
    qc.cancelQueries({ queryKey: installedKey }),
  ]);
  qc.setQueryData<InstalledPlugin[]>(installedKey, (old) => old && changeInstalled(old));
  qc.setQueryData<CatalogPlugin[]>(catalogKey, (old) => old?.map(changeCatalog));
  refresh(qc, catalogKey, installedKey);
}

/** Takes an app that is gone out of both lists. */
const dropFromLists = (qc: QueryClient, id: string) =>
  updateLists(
    qc,
    (old) => old.filter((p) => p.id !== id),
    (p) => (p.installedId === id ? { ...p, installedId: null } : p),
  );

/** Shows an app as on or off wherever it is loaded. */
function showEnabled(qc: QueryClient, id: string, enabled: boolean): void {
  qc.setQueryData<InstalledPlugin[]>(installedKey, (old) =>
    old?.map((p) => (p.id === id ? { ...p, enabled } : p)),
  );
  qc.setQueryData<InstalledPluginDetail>(pluginKey(id), (old) => old && { ...old, enabled });
}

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
    queryFn: async () => (await getInstalledPlugins()).map(withSwitch),
    enabled: enabled && !isSigningOut(qc),
  });
}

/** One installed app with its tools. */
export function usePlugin(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: pluginKey(id),
    queryFn: async () => {
      try {
        return withSwitch(await getPlugin(id));
      } catch (err) {
        // Removed in another tab: the lists here may still have it.
        if (isGone(err)) void dropFromLists(qc, id);
        throw err;
      }
    },
    enabled: !isSigningOut(qc),
  });
}

/** Every change of the account's apps. All throw `ApiError`; the caller shows it. */
export function usePluginActions() {
  const qc = useQueryClient();
  return useMemo(
    () => ({
      /** Installs an app of the marketplace; one that is already installed is returned as it is. */
      async install(catalogId: string): Promise<InstalledPlugin> {
        let plugin: InstalledPlugin;
        try {
          plugin = await postPlugin(catalogId);
        } catch (err) {
          // The answer may have been lost after the app was installed.
          refresh(qc, catalogKey, installedKey);
          throw err;
        }
        await updateLists(
          qc,
          (old) =>
            [...old.filter((p) => p.id !== plugin.id), plugin].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          (p) => (p.id === catalogId ? { ...p, installedId: plugin.id } : p),
        );
        return plugin;
      },

      /**
       * Shows the change at once, and takes it back when it fails. Changes of one app are
       * sent one after the other, so the last one is what the server keeps.
       */
      async setEnabled(id: string, enabled: boolean): Promise<void> {
        const change = switching.get(id) ?? {
          wanted: enabled,
          stored: !enabled,
          settled: Promise.resolve(),
        };
        switching.set(id, change);
        change.wanted = enabled;
        showEnabled(qc, id, enabled);

        const sent = change.settled.then(async () => {
          await patchPlugin(id, enabled);
          change.stored = enabled;
        });
        const settled = sent.catch(() => undefined);
        change.settled = settled;
        await settled;

        // An answer from before the change must not land after it.
        await Promise.all([
          qc.cancelQueries({ queryKey: installedKey }),
          qc.cancelQueries({ queryKey: pluginKey(id) }),
        ]);
        // With a later change on its way, that one does the rest.
        if (change.settled === settled) {
          switching.delete(id);
          showEnabled(qc, id, change.stored);
          // Also for a query that was cancelled on its first load: it has nothing to show.
          refresh(qc, installedKey, pluginKey(id));
          // It may have failed because the app is gone.
          if (change.stored !== change.wanted) refresh(qc, catalogKey);
        }
        return sent;
      },

      /** Removes an app; one that is already gone (another tab) counts as removed. */
      async remove(id: string): Promise<void> {
        try {
          await deletePlugin(id);
        } catch (err) {
          if (!isGone(err)) throw err;
        }
        await dropFromLists(qc, id);
        // Its page still shows it while it is being left: only the next visit asks again.
        void qc.invalidateQueries({ queryKey: pluginKey(id), refetchType: 'none' });
      },
    }),
    [qc],
  );
}
