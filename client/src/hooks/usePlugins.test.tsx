import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { CatalogPlugin, InstalledPlugin } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { catalogKey, installedKey } from '@/constants/queryKeys';
import { ApiError } from '@/libs/api';
import { markSigningOut } from '@/libs/signingOut';
import { fakePlugins } from '@/test/plugins';
import { useCatalog, useInstalledPlugins, usePlugin, usePluginActions } from './usePlugins';

let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return {
    qc,
    wrapper,
    installed: () => qc.getQueryData<InstalledPlugin[]>(installedKey),
    installedIds: () =>
      Object.fromEntries(
        (qc.getQueryData<CatalogPlugin[]>(catalogKey) ?? []).map((p) => [p.id, p.installedId]),
      ),
  };
}

async function loaded() {
  const env = setup();
  const { result } = renderHook(
    () => ({ catalog: useCatalog(), list: useInstalledPlugins(), actions: usePluginActions() }),
    { wrapper: env.wrapper },
  );
  await waitFor(() => {
    expect(result.current.catalog.data).toBeDefined();
    expect(result.current.list.data).toBeDefined();
  });
  return { ...env, actions: result.current.actions };
}

describe('reading', () => {
  it('waits until it is enabled', async () => {
    const { wrapper } = setup();
    const { result, rerender } = renderHook(({ on }) => useInstalledPlugins(on), {
      wrapper,
      initialProps: { on: false },
    });
    expect(apiFetch).not.toHaveBeenCalled();
    rerender({ on: true });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
  });

  it('asks for nothing once the session ended', async () => {
    const { qc, wrapper } = setup();
    markSigningOut(qc);
    renderHook(() => [useCatalog(), useInstalledPlugins(), usePlugin('i-deepwiki')], { wrapper });
    await act(async () => undefined);
    expect(apiFetch).not.toHaveBeenCalled();
  });
});

describe('usePluginActions', () => {
  it('install and remove change both lists', async () => {
    const { actions, installed, installedIds } = await loaded();
    await act(async () => {
      expect((await actions.install('context7')).id).toBe('i-context7');
    });
    expect(installed()?.map((p) => p.name)).toEqual(['Context7', 'DeepWiki']);
    expect(installedIds()).toEqual({ context7: 'i-context7', deepwiki: 'i-deepwiki' });
    await act(() => actions.remove('i-deepwiki'));
    expect(installed()?.map((p) => p.name)).toEqual(['Context7']);
    expect(installedIds()).toEqual({ context7: 'i-context7', deepwiki: null });
  });

  it('installing one that is already there does not list it twice', async () => {
    const { actions, installed } = await loaded();
    apiFetch.mockResolvedValueOnce({ plugin: server.store.installed[0] });
    await act(async () => void (await actions.install('deepwiki')));
    expect(installed()).toHaveLength(1);
  });

  it('an install during the first load of the list does not leave it loading', async () => {
    const { wrapper } = setup();
    let first = true;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (path === '/plugins' && !init && first) {
        first = false;
        return new Promise(() => undefined);
      }
      return server.fetch(path, init);
    });
    const { result } = renderHook(
      () => ({ list: useInstalledPlugins(), actions: usePluginActions() }),
      { wrapper },
    );
    await act(async () => void (await result.current.actions.install('context7')));
    await waitFor(() => expect(result.current.list.data).toHaveLength(2));
  });

  it('switches at once in the list and in the open app, and back when that fails', async () => {
    const { wrapper, installed } = setup();
    const { result } = renderHook(
      () => ({
        list: useInstalledPlugins(),
        one: usePlugin('i-deepwiki'),
        actions: usePluginActions(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.one.data && result.current.list.data).toBeTruthy());
    let fail: (err: unknown) => void = () => undefined;
    server.store.onWrite = () => new Promise((_, reject) => (fail = reject));
    let change!: Promise<void>;
    act(() => void (change = result.current.actions.setEnabled('i-deepwiki', false)));
    await waitFor(() => expect(result.current.one.data?.enabled).toBe(false));
    expect(installed()?.[0].enabled).toBe(false);
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/plugins/i-deepwiki', expect.anything()),
    );
    const failed = expect(change).rejects.toBeInstanceOf(ApiError);
    await act(async () => {
      fail(new ApiError(0, null));
      await failed;
    });
    await waitFor(() => expect(result.current.one.data?.enabled).toBe(true));
    expect(installed()?.[0].enabled).toBe(true);
  });

  /** Holds writes until told; `answers` has one entry per write that reached the server. */
  function holdWrites() {
    const answers: { ok(): void; fail(): void }[] = [];
    server.store.onWrite = () =>
      new Promise((resolve, reject) =>
        answers.push({ ok: resolve, fail: () => reject(new ApiError(0, null)) }),
      );
    return answers;
  }

  describe.each([
    ['open app', '/plugins/i-deepwiki', () => usePlugin('i-deepwiki').data],
    ['list', '/plugins', () => useInstalledPlugins().data?.[0]],
  ])('the %s on its first load while a switch runs', (_name, path, useApp) => {
    it.each([
      ['ok', false],
      ['fail', true],
    ] as const)('does not stay loading (%s)', async (answer, enabled) => {
      const { wrapper } = setup();
      const answers = holdWrites();
      let held = true;
      apiFetch.mockImplementation((asked: string, init?: RequestInit) => {
        if (asked !== path || init || !held) return server.fetch(asked, init);
        held = false;
        return new Promise(() => undefined);
      });
      const { result: actions } = renderHook(() => usePluginActions(), { wrapper });
      const change = actions.current.setEnabled('i-deepwiki', false).catch(() => undefined);
      await waitFor(() => expect(answers).toHaveLength(1));
      const { result } = renderHook(useApp, { wrapper });
      expect(held).toBe(false);
      await act(async () => {
        answers[0][answer]();
        await change;
      });
      await waitFor(() => expect(result.current?.enabled).toBe(enabled));
    });
  });

  it('an app opened while its switch runs already shows the new state', async () => {
    const { wrapper } = setup();
    const answers = holdWrites();
    const { result: actions } = renderHook(() => usePluginActions(), { wrapper });
    const change = actions.current.setEnabled('i-deepwiki', false);
    await waitFor(() => expect(answers).toHaveLength(1));
    const { result } = renderHook(() => usePlugin('i-deepwiki'), { wrapper });
    await waitFor(() => expect(result.current.data?.enabled).toBe(false));
    await act(async () => {
      answers[0].ok();
      await change;
    });
    expect(result.current.data?.enabled).toBe(false);
  });

  it('sends the changes of one app one after the other: the last one wins', async () => {
    const { actions, installed } = await loaded();
    const answers = holdWrites();
    let changes!: Promise<unknown>;
    act(() => {
      changes = Promise.all([
        actions.setEnabled('i-deepwiki', false),
        actions.setEnabled('i-deepwiki', true),
      ]);
    });
    expect(installed()?.[0].enabled).toBe(true);
    await waitFor(() => expect(answers).toHaveLength(1));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(answers).toHaveLength(1);
    await act(async () => answers[0].ok());
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(installed()?.[0].enabled).toBe(true);
    await act(async () => {
      answers[1].ok();
      await changes;
    });
    expect(installed()?.[0].enabled).toBe(true);
    expect(server.store.installed[0].enabled).toBe(true);
  });

  it('goes back to what the server has when every change failed', async () => {
    const { actions, installed } = await loaded();
    server.store.onWrite = () => Promise.reject(new ApiError(0, null));
    const get = server.fetch;
    apiFetch.mockImplementation((path: string, init?: RequestInit) =>
      init ? get(path, init) : Promise.reject(new ApiError(0, null)),
    );
    await act(() =>
      Promise.allSettled([
        actions.setEnabled('i-deepwiki', false),
        actions.setEnabled('i-deepwiki', true),
      ]),
    );
    expect(installed()?.[0].enabled).toBe(true);
  });

  it('a switch of an app that is gone refreshes both lists', async () => {
    const { actions, installed, installedIds } = await loaded();
    server.store.installed = [];
    await act(() => expect(actions.setEnabled('i-deepwiki', false)).rejects.toThrow());
    await waitFor(() => expect(installed()).toEqual([]));
    await waitFor(() => expect(installedIds().deepwiki).toBeNull());
  });

  it('an app that turns out to be gone leaves both lists', async () => {
    const { wrapper, installed, installedIds } = await loaded();
    server.store.installed = [];
    const { result } = renderHook(() => usePlugin('i-deepwiki'), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    await waitFor(() => expect(installed()).toEqual([]));
    expect(installedIds()).toEqual({ context7: null, deepwiki: null });
  });

  it('counts an app that is already gone as removed; other failures keep it', async () => {
    const { actions, installed } = await loaded();
    server.store.onWrite = () => Promise.reject(new ApiError(500, null));
    await act(() => expect(actions.remove('i-deepwiki')).rejects.toBeInstanceOf(ApiError));
    expect(installed()).toHaveLength(1);
    server.store.onWrite = async () => void (server.store.installed = []);
    await act(() => actions.remove('i-deepwiki'));
    expect(installed()).toEqual([]);
  });

  it('does not fetch again after the session ended', async () => {
    const { qc, actions } = await loaded();
    markSigningOut(qc);
    apiFetch.mockClear();
    await act(() => actions.remove('i-deepwiki'));
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
