import { act, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, replace } = vi.hoisted(() => ({ apiFetch: vi.fn(), replace: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import { ApiError } from '@/libs/api';
import { fakePlugins, notionInstalled } from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { PluginCallbackView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  server.store.installed = [notionInstalled()];
  replace.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});
afterEach(() => vi.restoreAllMocks());

function open(search: string) {
  window.history.replaceState({ kept: 1 }, '', `/plugins/callback${search}`);
  // Around everything: only then does React mount twice, as it does in development.
  return renderPage(<PluginCallbackView />, { wrapper: StrictMode });
}
const posts = () => apiFetch.mock.calls.filter(([, init]) => init?.method === 'POST');
const retry = () => screen.findByRole('link', { name: t.callbackRetry });

describe('PluginCallbackView', () => {
  it('posts once although React mounts twice, then opens the app and says so', async () => {
    const success = vi.spyOn(toast, 'success');
    open('?code=c1&state=s1&iss=https%3A%2F%2Fauth.example&other=x');
    expect(screen.getByRole('status')).toHaveTextContent(t.callbackBusy);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/plugins/i-notion'));
    expect(posts()).toEqual([
      [
        '/plugins/oauth/callback',
        {
          method: 'POST',
          body: JSON.stringify({ state: 's1', code: 'c1', iss: 'https://auth.example' }),
        },
      ],
    ]);
    expect(success.mock.calls).toEqual([['Đã kết nối Notion']]);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('takes the secrets out of the address bar before it sends them', async () => {
    let address = '';
    let state: unknown;
    apiFetch.mockImplementation((path: string, init?: RequestInit) => {
      if (init) [address, state] = [window.location.href, window.history.state];
      return server.fetch(path, init);
    });
    open('?code=c1&state=s1');
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(new URL(address).pathname).toBe('/plugins/callback');
    expect(new URL(address).search).toBe('');
    // The router's own keys live there.
    expect(state).toEqual({ kept: 1 });
  });

  it('still opens the app when its name cannot be loaded', async () => {
    const success = vi.spyOn(toast, 'success');
    server.store.installed = [];
    open('?code=c1&state=s1');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/plugins/i-notion'));
    expect(success).toHaveBeenCalledWith(t.callbackDoneUnnamed);
  });

  it.each([
    ['denied', '?error=access_denied&state=s1', t.callbackDeniedTitle, t.callbackDeniedBody],
    ['failed', '?code=c1&state=s1', t.callbackFailedTitle, t.callbackFailedBody],
  ] as const)('explains "%s" and leads back to the app', async (result, search, title, body) => {
    server.store.callback = { pluginId: 'i-notion', result };
    open(search);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(body);
    expect(await retry()).toHaveAttribute('href', '/plugins/i-notion');
    expect(window.location.search).toBe('');
    expect(replace).not.toHaveBeenCalled();
    expect(posts()).toHaveLength(1);
  });

  it('does not ask for another login of an app with too many tools', async () => {
    server.store.callback = { pluginId: 'i-custom', result: 'failed', reason: 'TOOLS_LIMIT' };
    open('?code=c1&state=s1');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Ứng dụng này có hơn 40 công cụ nên không dùng được, đăng nhập lại cũng vậy.',
    );
    expect(screen.getByRole('heading', { name: t.callbackFailedTitle })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: t.callbackRetry })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.manage })).toHaveAttribute(
      'href',
      '/plugins/i-custom',
    );
  });

  it('sends the error the app gave', async () => {
    server.store.callback = { pluginId: 'i-notion', result: 'denied' };
    open('?error=access_denied&state=s1');
    await retry();
    expect(JSON.parse(posts()[0][1].body)).toEqual({ state: 's1', error: 'access_denied' });
  });

  it('says that the login expired and leads to the marketplace', async () => {
    server.store.onWrite = () => Promise.reject(new ApiError(400, { code: 'PLUGIN_AUTH_EXPIRED' }));
    open('?code=c1&state=old');
    expect(await screen.findByRole('heading', { name: t.callbackExpiredTitle })).toBeVisible();
    expect(await retry()).toHaveAttribute('href', '/plugins');
  });

  it.each(['', '?code=c1', '?state='])(
    'without a login to finish (%s) it says so',
    async (search) => {
      open(search);
      expect(await screen.findByRole('heading', { name: t.callbackExpiredTitle })).toBeVisible();
      expect(await retry()).toHaveAttribute('href', '/plugins');
      expect(window.location.search).toBe('');
      expect(apiFetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    [new ApiError(0, null), messages.errors.NETWORK],
    [new ApiError(429, { code: 'RATE_LIMITED' }), messages.errors.RATE_LIMITED],
  ])('says why the request itself failed, and does not repeat it (%s)', async (err, text) => {
    server.store.onWrite = () => Promise.reject(err);
    open('?code=c1&state=s1');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(await retry()).toHaveAttribute('href', '/plugins');
    expect(posts()).toHaveLength(1);
  });

  it('does not pull the user back who has left meanwhile', async () => {
    let finish = (): void => undefined;
    server.store.onWrite = () => new Promise((resolve) => (finish = resolve));
    const { unmount } = open('?code=c1&state=s1');
    await waitFor(() => expect(posts()).toHaveLength(1));
    unmount();
    await act(async () => {
      finish();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(replace).not.toHaveBeenCalled();
  });
});
