import { screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, params } = vi.hoisted(() => ({ apiFetch: vi.fn(), params: { value: '' } }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
const { goToAppLogin } = vi.hoisted(() => ({ goToAppLogin: vi.fn() }));
vi.mock('@/libs/appLogin', async (orig) => ({
  ...(await orig<typeof import('@/libs/appLogin')>()),
  goToAppLogin,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(params.value),
  useRouter: () => ({ push: vi.fn() }),
}));

import { ApiError } from '@/libs/api';
import {
  CUSTOM_LOGIN_URL,
  CUSTOM_URL,
  customInstalled,
  customLost,
  fakePlugins,
  installedOf,
  LOGIN_URL,
  notionInstalled,
  notionLost,
  notionPackage,
} from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { PluginsView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  params.value = '';
  window.history.replaceState(null, '', '/plugins');
  goToAppLogin.mockReset().mockReturnValue(true);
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

describe('adding by address', () => {
  const addButton = () => screen.getByRole('button', { name: t.addByAddress });

  it('opens from beside the title, and gives the focus back however it closes', async () => {
    const { user } = renderPage(<PluginsView />);
    // jsdom has no layout, so this pins the classes: under the title below 700px.
    expect(addButton().parentElement).toHaveClass('flex-col', 'min-[700px]:flex-row');
    for (const close of [
      () => user.keyboard('{Escape}'),
      () => user.click(screen.getByRole('button', { name: t.cancel })),
    ]) {
      await user.click(addButton());
      expect(screen.getByRole('dialog', { name: t.addByAddress })).toBeInTheDocument();
      await close();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(addButton()).toHaveFocus());
    }
  });

  it('an app whose login is put off is in the list, waiting for it', async () => {
    params.value = 'tab=installed';
    server.store.authorizationUrl = CUSTOM_LOGIN_URL;
    const { user } = renderPage(<PluginsView />);
    await screen.findByRole('link', { name: /DeepWiki/ });
    await user.click(addButton());
    await user.type(screen.getByRole('textbox', { name: t.nameLabel }), 'Kho nội bộ');
    await user.type(screen.getByRole('textbox', { name: t.addressLabel }), `${CUSTOM_URL}{Enter}`);
    await user.click(await screen.findByRole('button', { name: t.later }));
    await waitFor(() => expect(addButton()).toHaveFocus());
    expect(await screen.findByRole('link', { name: /Kho nội bộ/ })).toHaveTextContent(t.lost);
    expect(goToAppLogin).not.toHaveBeenCalled();
    expect(window.location.href).not.toContain('kho');
  });
});

describe('the marketplace', () => {
  it('shows what an app is and links to the right page', async () => {
    server.store.packages[0].skills = [{ id: 'context7:tra-tai-lieu', description: 'd' }];
    renderPage(<PluginsView />);
    const context7 = await card('Context7');
    expect(within(context7).getByText('1 skill · không cần đăng nhập')).toBeInTheDocument();
    expect(context7).toHaveTextContent('Tra tài liệu mới nhất');
    expect(within(context7).getByRole('link', { name: 'Chi tiết Context7' })).toHaveAttribute(
      'href',
      '/plugins/catalog/context7',
    );
    const deepwiki = await card('DeepWiki');
    expect(within(deepwiki).getByText('Không cần đăng nhập')).toBeInTheDocument();
    expect(deepwiki).toHaveTextContent(t.installed);
    expect(within(deepwiki).queryByRole('button')).not.toBeInTheDocument();
    expect(within(deepwiki).getByRole('link')).toHaveAttribute('href', '/plugins/i-deepwiki');
  });

  it('an app that needs a login is not installed from here: its page comes first', async () => {
    const skills = ['a', 'b'].map((name) => ({ id: `notion:${name}`, description: 'd' }));
    server.store.packages = [
      { ...notionPackage(), skills },
      { ...notionPackage(), id: 'linear', name: 'Linear' },
    ];
    renderPage(<PluginsView />);
    const notion = await card('Notion');
    expect(within(notion).getByText('2 skill · cần đăng nhập')).toBeInTheDocument();
    expect(within(await card('Linear')).getByText('Cần đăng nhập')).toBeInTheDocument();
    expect(within(notion).getByRole('link', { name: 'Cài Notion' })).toHaveAttribute(
      'href',
      '/plugins/catalog/notion',
    );
    expect(within(notion).queryByRole('button')).not.toBeInTheDocument();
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

  it('a connected app says so, beside whether it is on', async () => {
    server.store.installed = [
      notionInstalled(),
      notionInstalled({ id: 'i-linear', name: 'Linear', enabled: false }),
    ];
    renderPage(<PluginsView />);
    expect(await screen.findByRole('link', { name: /Notion/ })).toHaveTextContent(t.connectedOn);
    expect(screen.getByRole('link', { name: /Linear/ })).toHaveTextContent(t.connectedOff);
    expect(screen.queryByRole('button', { name: /Kết nối lại/ })).not.toBeInTheDocument();
  });

  it('says how many skills an app brings, unless it lost its connection', async () => {
    const skills = [{ id: 'notion:tom-tat', description: 'd' }];
    server.store.installed = [
      installedOf({ skills }),
      notionInstalled({ skills }),
      { ...notionLost(), id: 'i-lost', name: 'Linear', skills },
    ];
    renderPage(<PluginsView />);
    const row = async (name: RegExp) => screen.findByRole('link', { name });
    expect(await row(/DeepWiki/)).toHaveTextContent('Đang bật · 1 skill');
    expect(await row(/Notion/)).toHaveTextContent('Đã kết nối · Đang bật · 1 skill');
    expect(await row(/Linear/)).not.toHaveTextContent('skill');
  });

  it('a lost app says so and is connected again from its row', async () => {
    server.store.installed = [notionLost()];
    const { user } = renderPage(<PluginsView />);
    expect(await screen.findByRole('link', { name: /Notion/ })).toHaveTextContent(t.lost);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kết nối lại Notion' }));
    await waitFor(() => expect(goToAppLogin).toHaveBeenCalledWith(LOGIN_URL));
    expect(apiFetch).toHaveBeenCalledWith('/plugins/i-notion/connect', { method: 'POST' });
    // Until the browser has left.
    const busy = screen.getByRole('button', { name: 'Đang mở trang đăng nhập Notion' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    await user.click(busy);
    expect(goToAppLogin).toHaveBeenCalledTimes(1);
  });

  it('marks an app that was added by its address, and only that one', async () => {
    server.store.installed = [installedOf(), customInstalled()];
    renderPage(<PluginsView />);
    expect(await screen.findByRole('link', { name: /Kho nội bộ/ })).toHaveTextContent(t.custom);
    expect(screen.getByRole('link', { name: /DeepWiki/ })).not.toHaveTextContent(t.custom);
  });

  it('a lost one of those shows where the login is before it leaves', async () => {
    server.store.installed = [customLost()];
    server.store.authorizationUrl = CUSTOM_LOGIN_URL;
    const { user } = renderPage(<PluginsView />);
    const button = await screen.findByRole('button', { name: 'Kết nối lại Kho nội bộ' });
    await user.click(button);
    const dialog = await screen.findByRole('dialog', {
      name: 'Bạn sẽ đăng nhập tại login.kho-example.com:8443',
    });
    expect(goToAppLogin).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: t.later })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: t.later }));
    await waitFor(() => expect(button).toHaveFocus());

    await user.click(button);
    await user.click(await screen.findByRole('button', { name: t.continue }));
    expect(goToAppLogin).toHaveBeenCalledWith(CUSTOM_LOGIN_URL);
  });

  it('a lost app that needs no login after all shows its new state', async () => {
    server.store.installed = [notionLost()];
    server.store.authorizationUrl = undefined;
    const { user } = renderPage(<PluginsView />);
    const button = await screen.findByRole('button', { name: 'Kết nối lại Notion' });
    server.store.installed = [notionInstalled()];
    await user.click(button);
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Notion/ })).toHaveTextContent(t.connectedOn),
    );
    expect(goToAppLogin).not.toHaveBeenCalled();
  });

  it('a lost app that was removed elsewhere leaves the list', async () => {
    const error = vi.spyOn(toast, 'error');
    server.store.installed = [notionLost()];
    const { user } = renderPage(<PluginsView />);
    const button = await screen.findByRole('button', { name: 'Kết nối lại Notion' });
    server.store.installed = [];
    await user.click(button);
    expect(await screen.findByText(t.emptyInstalled)).toBeInTheDocument();
    expect(error).toHaveBeenCalledWith(messages.errors.NOT_FOUND);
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
