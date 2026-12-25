'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type {
  AuthCallbackResult,
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
  InstallResult,
  ToolRule,
} from '@ai-chatbot/shared';
import { catalogKey, installedKey, pluginKey, pluginsKey } from '@/constants/queryKeys';
import {
  deleteConnection,
  deletePlugin,
  getCatalog,
  getInstalledPlugins,
  getPlugin,
  patchPlugin,
  postAuthCallback,
  postConnect,
  postPlugin,
  putToolRule,
  type AuthCallbackInput,
  type NewPlugin,
} from '@/requests/plugins';
import { ApiError } from '@/libs/api';
import { isSigningOut } from '@/libs/signingOut';

/** A value that is on its way to the server. */
interface Change<T> {
  /** What the user chose last. */
  wanted: T;
  /** What the server has, as far as known. */
  stored: T;
  /** Settles, never rejects, once every change so far was answered. */
  settled: Promise<void>;
}

/** Switches on their way to the server, by app. */
const switching = new Map<string, Change<boolean>>();
/** Rights on their way to the server, by `ruleId`. */
const ruling = new Map<string, Change<ToolRule>>();
const ruleId = (pluginId: string, tool: string) => `${pluginId}/${tool}`;

/** An answer may be older than a change that is still on its way: the change is what counts. */
function withSwitch<T extends InstalledPlugin>(plugin: T): T {
  const change = switching.get(plugin.id);
  return change ? { ...plugin, enabled: change.wanted } : plugin;
}

/** The same for an app with its tools. */
function withChanges(plugin: InstalledPluginDetail): InstalledPluginDetail {
  const tools = plugin.tools.map((tool) => {
    const change = ruling.get(ruleId(plugin.id, tool.name));
    return change ? { ...tool, rule: change.wanted } : tool;
  });
  return { ...withSwitch(plugin), tools };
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

/** Installs an app and puts it into the loaded lists. */
async function installApp(qc: QueryClient, app: NewPlugin): Promise<InstallResult> {
  let result: InstallResult;
  try {
    result = await postPlugin(app);
  } catch (err) {
    // The answer may have been lost after the app was installed.
    refresh(qc, catalogKey, installedKey);
    throw err;
  }
  const { plugin } = result;
  await updateLists(
    qc,
    (old) =>
      [...old.filter((p) => p.id !== plugin.id), plugin].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    (p) => (p.id === plugin.catalogId ? { ...p, installedId: plugin.id } : p),
  );
  // One that was there already may have been loaded as lost.
  refresh(qc, pluginKey(plugin.id));
  return result;
}

/** After a failure: an app that turns out to be gone leaves the lists, and its page says so. */
async function forgetIfGone(qc: QueryClient, id: string, err: unknown): Promise<void> {
  if (!isGone(err)) return;
  await dropFromLists(qc, id);
  refresh(qc, pluginKey(id));
}

/** Shows an app as on or off wherever it is loaded. */
function showEnabled(qc: QueryClient, id: string, enabled: boolean): void {
  qc.setQueryData<InstalledPlugin[]>(installedKey, (old) =>
    old?.map((p) => (p.id === id ? { ...p, enabled } : p)),
  );
  qc.setQueryData<InstalledPluginDetail>(pluginKey(id), (old) => old && { ...old, enabled });
}

/** Shows the right of one tool where the app is loaded. */
function showRule(qc: QueryClient, id: string, toolName: string, rule: ToolRule): void {
  qc.setQueryData<InstalledPluginDetail>(
    pluginKey(id),
    (old) =>
      old && {
        ...old,
        tools: old.tools.map((tool) => (tool.name === toolName ? { ...tool, rule } : tool)),
      },
  );
}

/** An answer from before a change must not land after it. */
const cancelReads = (qc: QueryClient, keys: (readonly string[])[]) =>
  Promise.all(keys.map((queryKey) => qc.cancelQueries({ queryKey })));

/**
 * Shows a change at once, and takes it back when it fails. Changes under one `key` are sent
 * one after the other, so the last one is what the server keeps. Throws what `send` throws.
 */
async function sendInOrder<T>(
  qc: QueryClient,
  changes: Map<string, Change<T>>,
  key: string,
  {
    value,
    stored,
    show,
    send,
    shownIn,
    onTakenBack,
  }: {
    value: T;
    /** What the server has when no change of this key is on its way. */
    stored: T;
    show(value: T): void;
    send(): Promise<unknown>;
    /** The queries that show the value. */
    shownIn: (readonly string[])[];
    onTakenBack?(): void;
  },
): Promise<void> {
  const change = changes.get(key) ?? { wanted: value, stored, settled: Promise.resolve() };
  changes.set(key, change);
  change.wanted = value;
  show(value);

  const sent = change.settled.then(async () => {
    await send();
    change.stored = value;
  });
  const settled = sent.catch(() => undefined);
  change.settled = settled;
  await settled;

  await cancelReads(qc, shownIn);
  // With a later change on its way, that one does the rest.
  if (change.settled === settled) {
    changes.delete(key);
    show(change.stored);
    // Also for a query that was cancelled on its first load: it has nothing to show.
    refresh(qc, ...shownIn);
    if (change.stored !== change.wanted) onTakenBack?.();
  }
  return sent;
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

export const installedQuery = {
  queryKey: installedKey,
  queryFn: async () => (await getInstalledPlugins()).map(withSwitch),
};

/** The account's apps by name. `enabled` lets a menu wait until it opens. */
export function useInstalledPlugins(enabled = true) {
  const qc = useQueryClient();
  return useQuery({
    ...installedQuery,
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
        return withChanges(await getPlugin(id));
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
      /**
       * Installs an app of the marketplace; one that is already installed is returned as it
       * is. One that waits for a login comes with the address of it.
       */
      install: (catalogId: string): Promise<InstallResult> => installApp(qc, { catalogId }),

      /** The same for an app the marketplace does not have. */
      add: (app: { name: string; url: string }): Promise<InstallResult> => installApp(qc, app),
      /** Switches an app on or off for the whole account. */
      setEnabled: (id: string, enabled: boolean): Promise<void> =>
        sendInOrder(qc, switching, id, {
          value: enabled,
          stored: !enabled,
          show: (value) => showEnabled(qc, id, value),
          send: () => patchPlugin(id, enabled),
          shownIn: [installedKey, pluginKey(id)],
          // It may have failed because the app is gone.
          onTakenBack: () => refresh(qc, catalogKey),
        }),

      /** Sets whether the AI may run one tool of an app that is loaded. */
      setToolRule(id: string, toolName: string, rule: ToolRule): Promise<void> {
        const loaded = qc.getQueryData<InstalledPluginDetail>(pluginKey(id));
        return sendInOrder(qc, ruling, ruleId(id, toolName), {
          value: rule,
          stored: loaded?.tools.find((tool) => tool.name === toolName)?.rule ?? rule,
          show: (value) => showRule(qc, id, toolName, value),
          send: () => putToolRule(id, toolName, rule),
          shownIn: [pluginKey(id)],
        });
      },

      /** Starts a new login of an app; the answer has its address. */
      async connect(id: string): Promise<InstallResult> {
        let result: InstallResult;
        try {
          result = await postConnect(id);
        } catch (err) {
          await forgetIfGone(qc, id, err);
          throw err;
        }
        // No login needed: what is on screen as lost is out of date.
        if (result.authorizationUrl === undefined) refresh(qc, installedKey, pluginKey(id));
        return result;
      },

      /** Ends the login of an app. Its rights and switches stay. */
      async disconnect(id: string): Promise<void> {
        try {
          await deleteConnection(id);
        } catch (err) {
          await forgetIfGone(qc, id, err);
          throw err;
        }
        const keys = [installedKey, pluginKey(id)];
        await cancelReads(qc, keys);
        const lost = { status: 'needs_auth', connectedAt: null } as const;
        qc.setQueryData<InstalledPlugin[]>(installedKey, (old) =>
          old?.map((p) => (p.id === id ? { ...p, ...lost } : p)),
        );
        qc.setQueryData<InstalledPluginDetail>(pluginKey(id), (old) => old && { ...old, ...lost });
        refresh(qc, ...keys);
      },

      /** Hands in what an app sent the browser back with. `name` is null when unknown. */
      async finishLogin(
        input: AuthCallbackInput,
      ): Promise<AuthCallbackResult & { name: string | null }> {
        const answer = await postAuthCallback(input);
        refresh(qc, pluginsKey);
        if (answer.result !== 'connected') return { ...answer, name: null };
        // The next page shows the app, so this is no extra request.
        const plugin = await qc
          .fetchQuery({
            queryKey: pluginKey(answer.pluginId),
            queryFn: async () => withChanges(await getPlugin(answer.pluginId)),
          })
          .catch(() => null);
        return { ...answer, name: plugin?.name ?? null };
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
