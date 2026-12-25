import { screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, params } = vi.hoisted(() => ({ apiFetch: vi.fn(), params: { value: '' } }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(params.value),
}));

import { ApiError } from '@/libs/api';
import { fakePlugins, installedOf } from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { PluginsView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  params.value = '';
  window.history.replaceState(null, '', '/plugins');
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});
afterEach(() => vi.restoreAllMocks());

const card = async (name: string) =>
  (await screen.findByRole('heading', { name })).closest('li') as HTMLElement;
const installButton = () => screen.findByRole('button', { name: 'Cài Context7' });

describe('tabs', () => {
  it('starts on the marketplace, counts the installed apps and puts the tab in the URL', async () => {
    const { user } = renderPage(<PluginsView />);
    expect(screen.getByRole('tab', { name: t.tabExplore })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.click(await screen.findByRole('tab', { name: 'Đã cài (1)' }));
    expect(window.location.search).toBe('?tab=installed');
  });

  it('?tab=installed opens the installed apps; the other tab drops it from the URL', async () => {
    params.value = 'tab=installed';
    window.history.replaceState(null, '', '/plugins?tab=installed');
    const { user } = renderPage(<PluginsView />);
    expect(await screen.findByRole('switch', { name: 'Bật DeepWiki' })).toBeChecked();
    expect(screen.getByRole('tab', { name: 'Đã cài (1)' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.click(screen.getByRole('tab', { name: t.tabExplore }));
    expect(window.location.pathname + window.location.search).toBe('/plugins');
  });
});

describe('the marketplace', () => {
  it('shows what an app is and links to the right page', async () => {
    renderPage(<PluginsView />);
    const context7 = await card('Context7');
    expect(context7).toHaveTextContent('2 công cụ · không cần đăng nhập');
    expect(context7).toHaveTextContent('Tra tài liệu mới nhất');
    expect(within(context7).getByRole('link', { name: 'Chi tiết Context7' })).toHaveAttribute(
      'href',
      '/plugins/catalog/context7',
    );
    const deepwiki = await card('DeepWiki');
    expect(deepwiki).toHaveTextContent(t.installed);
    expect(within(deepwiki).queryByRole('button')).not.toBeInTheDocument();
    expect(within(deepwiki).getByRole('link')).toHaveAttribute('href', '/plugins/i-deepwiki');
  });

  it('searches without case and accents, and says so when nothing matches', async () => {
    const { user } = renderPage(<PluginsView />);
    await card('Context7');
    const box = screen.getByRole('searchbox', { name: t.search });
    await user.type(box, ' HOI dap ');
    expect(screen.getByRole('heading', { name: 'DeepWiki' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Context7' })).not.toBeInTheDocument();
    await user.clear(box);
    await user.type(box, 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('Không có ứng dụng nào khớp với “zzz”.');
  });

  it('installs: progress, no second press, then installed with the focus kept', async () => {
    let finish = (): void => undefined;
    server.store.onWrite = () => new Promise((resolve) => (finish = resolve));
    const { user } = renderPage(<PluginsView />);
    await screen.findByRole('tab', { name: 'Đã cài (1)' });
    await user.click(await installButton());
    const busy = screen.getByRole('button', { name: 'Đang cài Context7' });
    expect(busy).toHaveTextContent(t.installing);
    await user.click(busy);
    expect(apiFetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([
      ['/plugins', { method: 'POST', body: JSON.stringify({ catalogId: 'context7' }) }],
    ]);
    finish();
    const done = await within(await card('Context7')).findByText(t.installed);
    await waitFor(() => expect(done).toHaveFocus());
    expect(await screen.findByRole('tab', { name: 'Đã cài (2)' })).toBeInTheDocument();
  });

  it.each([
    [new ApiError(502, { code: 'PLUGIN_UNREACHABLE' }), messages.errors.PLUGIN_UNREACHABLE],
    [
      new ApiError(409, { code: 'LIMIT_REACHED' }),
      'Bạn đã cài đủ 20 ứng dụng. Gỡ bớt rồi thử lại.',
    ],
  ])('says why an install failed and can be tried again (%s)', async (err, message) => {
    const error = vi.spyOn(toast, 'error');
    server.store.onWrite = () => Promise.reject(err);
    const { user } = renderPage(<PluginsView />);
    await user.click(await installButton());
    await waitFor(() => expect(error).toHaveBeenCalledWith(message));
    expect(await installButton()).toBeEnabled();
  });

  it('offers a retry when it cannot be loaded, and says when it is empty', async () => {
    server.store.packages = [];
    apiFetch.mockRejectedValue(new ApiError(500, null));
    const { user } = renderPage(<PluginsView />);
    expect(screen.getByRole('status')).toHaveTextContent(messages.settings.loading);
    expect(await screen.findByText(t.loadFailed)).toBeInTheDocument();
    apiFetch.mockImplementation(server.fetch);
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByText(t.emptyCatalog)).toBeInTheDocument();
  });
});

describe('the installed apps', () => {
  beforeEach(() => {
    params.value = 'tab=installed';
  });

  it('shows the state in words and links to the app', async () => {
    renderPage(<PluginsView />);
    const link = await screen.findByRole('link', { name: /DeepWiki/ });
    expect(link).toHaveAttribute('href', '/plugins/i-deepwiki');
    expect(link).toHaveTextContent(t.on);
    expect(screen.getByText(t.installedNote)).toBeInTheDocument();
  });

  it('switches at once, and comes back when that fails', async () => {
    const error = vi.spyOn(toast, 'error');
    let fail: (err: unknown) => void = () => undefined;
    server.store.onWrite = () => new Promise((_, reject) => (fail = reject));
    const { user } = renderPage(<PluginsView />);
    const toggle = await screen.findByRole('switch', { name: 'Bật DeepWiki' });
    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(screen.getByText(t.off)).toBeInTheDocument();
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/plugins/i-deepwiki', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: false }),
      }),
    );
    fail(new ApiError(0, null));
    await waitFor(() => expect(toggle).toBeChecked());
    expect(error).toHaveBeenCalledWith(messages.errors.NETWORK);
  });

  it('accepts another press while the first change runs', async () => {
    let finish = (): void => undefined;
    server.store.onWrite = () => new Promise((resolve) => (finish = resolve));
    const { user } = renderPage(<PluginsView />);
    const toggle = await screen.findByRole('switch', { name: 'Bật DeepWiki' });
    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    server.store.onWrite = async () => undefined;
    finish();
    const patches = () => apiFetch.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    await waitFor(() => expect(patches()).toHaveLength(2));
    await waitFor(() => expect(server.store.installed[0].enabled).toBe(true));
    expect(toggle).toBeChecked();
  });

  it('an app that is no longer supported has no switch', async () => {
    server.store.installed = [installedOf({ supported: false })];
    renderPage(<PluginsView />);
    expect(await screen.findByRole('link', { name: /DeepWiki/ })).toHaveTextContent(t.unsupported);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('says when nothing is installed', async () => {
    server.store.installed = [];
    renderPage(<PluginsView />);
    expect(await screen.findByText(t.emptyInstalled)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Đã cài (0)' })).toBeInTheDocument();
  });

  it('offers a retry when they cannot be loaded', async () => {
    apiFetch.mockRejectedValue(new ApiError(500, null));
    const { user } = renderPage(<PluginsView />);
    expect(await screen.findByText(t.loadFailed)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: t.tabInstalled })).toBeInTheDocument();
    apiFetch.mockImplementation(server.fetch);
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByRole('link', { name: /DeepWiki/ })).toBeInTheDocument();
  });
});
