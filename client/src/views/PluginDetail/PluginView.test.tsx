import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, replace } = vi.hoisted(() => ({ apiFetch: vi.fn(), replace: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
const { goToAppLogin } = vi.hoisted(() => ({ goToAppLogin: vi.fn() }));
vi.mock('@/libs/appLogin', async (orig) => ({
  ...(await orig<typeof import('@/libs/appLogin')>()),
  goToAppLogin,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

import { ApiError } from '@/libs/api';
import {
  CUSTOM_LOGIN_URL,
  customInstalled,
  customLost,
  fakePlugins,
  installedOf,
  LOGIN_URL,
  notionInstalled,
  notionLost,
} from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { PluginView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  replace.mockReset();
  goToAppLogin.mockReset().mockReturnValue(true);
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});
afterEach(() => vi.restoreAllMocks());

const removeButton = () => screen.findByRole('button', { name: t.remove });

describe('PluginView', () => {
  it('shows the app with its tools', async () => {
    renderPage(<PluginView id="i-deepwiki" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'DeepWiki' })).toBeInTheDocument();
    expect(screen.getByText('mcp.deepwiki.com')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: t.tools })).toHaveTextContent('Tra tài liệu');
    expect(screen.getByRole('link', { name: t.title })).toHaveAttribute(
      'href',
      '/plugins?tab=installed',
    );
  });

  it('lists the skills it brings', async () => {
    server.store.installed = [
      installedOf({ skills: [{ id: 'deepwiki:hoi-repo', description: 'Hỏi về một repo' }] }),
    ];
    renderPage(<PluginView id="i-deepwiki" />);
    const skills = await screen.findByRole('region', { name: 'Skill trong gói' });
    expect(skills).toHaveTextContent('/deepwiki:hoi-repo');
    expect(skills).toHaveTextContent('Hỏi về một repo');
  });

  it('switches at once, and comes back when that fails', async () => {
    const error = vi.spyOn(toast, 'error');
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    const toggle = await screen.findByRole('switch', { name: 'Bật DeepWiki' });
    await user.click(toggle);
    await waitFor(() => expect(server.store.installed[0].enabled).toBe(false));
    expect(toggle).not.toBeChecked();

    server.store.onWrite = () => Promise.reject(new ApiError(500, null));
    await user.click(toggle);
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.INTERNAL));
    expect(toggle).not.toBeChecked();
  });

  it('asks before removing, then goes back to the installed apps', async () => {
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    await user.click(await removeButton());
    let dialog = await screen.findByRole('alertdialog', { name: t.removeTitle });
    expect(dialog).toHaveTextContent('DeepWiki');
    await user.click(within(dialog).getByRole('button', { name: t.cancel }));
    expect(server.store.installed).toHaveLength(1);
    await waitFor(async () => expect(await removeButton()).toHaveFocus());

    await user.click(await removeButton());
    dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: t.remove }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/plugins?tab=installed'));
    expect(server.store.installed).toEqual([]);
  });

  it('stays, with the dialog open, when it cannot be removed', async () => {
    const error = vi.spyOn(toast, 'error');
    server.store.onWrite = () => Promise.reject(new ApiError(0, null));
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    await user.click(await removeButton());
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: t.remove,
    });
    await user.click(confirm);
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(confirm).toBeEnabled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('an app that is no longer supported can only be removed', async () => {
    server.store.installed = [installedOf({ supported: false, description: '', host: '' })];
    renderPage(<PluginView id="i-deepwiki" />);
    expect(await screen.findByText(t.unsupported)).toBeInTheDocument();
    expect(await removeButton()).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: t.tools })).not.toBeInTheDocument();
  });

  it('says when the app is not there', async () => {
    renderPage(<PluginView id="nope" />);
    expect(await screen.findByRole('heading', { name: t.goneTitle })).toBeInTheDocument();
  });

  it('a failure is not "gone": it offers a retry', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    expect(await screen.findByText(t.oneLoadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByRole('heading', { name: 'DeepWiki' })).toBeInTheDocument();
  });
});

describe('an app added by its address', () => {
  it('is marked; a tool has its own name and only claims to read', async () => {
    server.store.installed = [customInstalled()];
    server.store.tools = [
      { name: 'list_items', label: 'list_items', access: 'write', declaredReadOnly: true },
      { name: 'add_item', label: 'add_item', access: 'write' },
    ];
    server.store.rules = { list_items: 'ask', add_item: 'ask' };
    renderPage(<PluginView id="i-custom" />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Kho nội bộ' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Tự thêm')).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: t.toolRights })).getAllByRole(
      'listitem',
    );
    expect(rows[0]).toHaveTextContent('list_items');
    expect(rows[0]).toHaveTextContent('Ứng dụng khai là chỉ đọc');
    expect(rows[1]).toHaveTextContent('Có thể thay đổi dữ liệu');
    expect(screen.queryByRole('region', { name: t.skills })).not.toBeInTheDocument();
  });

  it('a package is not marked, also when it is gone', async () => {
    server.store.installed = [installedOf({ supported: false, host: '' })];
    renderPage(<PluginView id="i-deepwiki" />);
    await screen.findByText(t.unsupported);
    expect(screen.queryByText('Tự thêm')).not.toBeInTheDocument();
  });

  it('shows where the login is before it leaves', async () => {
    server.store.installed = [customLost()];
    server.store.authorizationUrl = CUSTOM_LOGIN_URL;
    const { user } = renderPage(<PluginView id="i-custom" />);
    const button = await screen.findByRole('button', { name: 'Kết nối lại Kho nội bộ' });
    await user.click(button);
    await screen.findByRole('dialog', { name: 'Bạn sẽ đăng nhập tại login.kho-example.com:8443' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(button).toHaveFocus());
    expect(goToAppLogin).not.toHaveBeenCalled();
    await user.click(button);
    await user.click(await screen.findByRole('button', { name: t.continue }));
    expect(goToAppLogin).toHaveBeenCalledWith(CUSTOM_LOGIN_URL);
    // "Back" from the login, which works only once: the next one is asked for again.
    fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(button).toBeEnabled();
  });

  it('a lost one that works again without a login is no longer shown as lost', async () => {
    server.store.installed = [customLost()];
    server.store.authorizationUrl = undefined;
    const { user } = renderPage(<PluginView id="i-custom" />);
    const button = await screen.findByRole('button', { name: 'Kết nối lại Kho nội bộ' });
    server.store.installed = [customInstalled()];
    await user.click(button);
    await waitFor(() => expect(screen.queryByText(t.lost)).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { level: 1, name: 'Kho nội bộ' })).toBeInTheDocument();
    expect(goToAppLogin).not.toHaveBeenCalled();
  });

  it('does not offer a login it would not follow', async () => {
    const error = vi.spyOn(toast, 'error');
    server.store.installed = [customLost()];
    server.store.authorizationUrl = 'http://login.kho-example.com/';
    const { user } = renderPage(<PluginView id="i-custom" />);
    await user.click(await screen.findByRole('button', { name: 'Kết nối lại Kho nội bộ' }));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.PLUGIN_UNREACHABLE));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the connection', () => {
  const connection = () => screen.findByRole('group', { name: /kết nối/i });

  it('an app without a login has none', async () => {
    renderPage(<PluginView id="i-deepwiki" />);
    await screen.findByRole('heading', { level: 1, name: 'DeepWiki' });
    expect(screen.queryByRole('group', { name: /kết nối/i })).not.toBeInTheDocument();
  });

  it('shows since when, and asks before it ends', async () => {
    server.store.installed = [notionInstalled()];
    server.store.rules = { resolve: 'auto', docs: 'block' };
    const { user } = renderPage(<PluginView id="i-notion" />);
    expect(await connection()).toHaveTextContent('Đã kết nối');
    expect(await connection()).toHaveTextContent('Từ 25/12/2026');
    const button = screen.getByRole('button', { name: t.disconnect });
    await user.click(button);
    let dialog = await screen.findByRole('alertdialog', { name: 'Ngắt kết nối với Notion?' });
    await user.click(within(dialog).getByRole('button', { name: t.cancel }));
    await waitFor(() => expect(button).toHaveFocus());
    expect(server.store.installed[0].status).toBe('ready');

    await user.click(button);
    dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: t.disconnect }));
    expect(await screen.findByRole('button', { name: 'Kết nối lại Notion' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await connection()).toHaveTextContent(t.lost);
    // The button that opened the dialog is gone.
    await waitFor(async () => expect(await connection()).toHaveFocus());
    expect(apiFetch).toHaveBeenCalledWith('/plugins/i-notion/connection', { method: 'DELETE' });
    expect(screen.getByRole('combobox', { name: /Tra tài liệu/ })).toHaveValue('block');
  });

  it('stays connected, with the dialog open, when it cannot be ended', async () => {
    const error = vi.spyOn(toast, 'error');
    server.store.installed = [notionInstalled()];
    server.store.onWrite = () => Promise.reject(new ApiError(0, null));
    const { user } = renderPage(<PluginView id="i-notion" />);
    await user.click(await screen.findByRole('button', { name: t.disconnect }));
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: t.disconnect,
    });
    await user.click(confirm);
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(confirm).toBeEnabled();
  });

  it('a lost one is connected again; the button works again when the user comes back', async () => {
    server.store.installed = [notionLost()];
    const { user } = renderPage(<PluginView id="i-notion" />);
    expect(await connection()).toHaveTextContent('Mất kết nối');
    await user.click(screen.getByRole('button', { name: 'Kết nối lại Notion' }));
    await waitFor(() => expect(goToAppLogin).toHaveBeenCalledWith(LOGIN_URL));
    expect(screen.getByRole('button', { name: /Đang mở trang/ })).toBeInTheDocument();
    // "Back" from the login: the browser shows the page as it was left.
    fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
    expect(await screen.findByRole('button', { name: 'Kết nối lại Notion' })).toBeInTheDocument();
  });

  it.each([
    [
      'the login cannot start',
      new ApiError(502, { code: 'PLUGIN_UNREACHABLE' }),
      'PLUGIN_UNREACHABLE',
    ],
    ['too many tries', new ApiError(429, { code: 'RATE_LIMITED' }), 'RATE_LIMITED'],
  ] as const)('says why: %s', async (_name, err, code) => {
    const error = vi.spyOn(toast, 'error');
    server.store.installed = [notionLost()];
    server.store.onWrite = () => Promise.reject(err);
    const { user } = renderPage(<PluginView id="i-notion" />);
    await user.click(await screen.findByRole('button', { name: 'Kết nối lại Notion' }));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors[code]));
    expect(screen.getByRole('button', { name: 'Kết nối lại Notion' })).toBeInTheDocument();
    expect(goToAppLogin).not.toHaveBeenCalled();
  });

  it('does not leave for an address it refuses', async () => {
    const error = vi.spyOn(toast, 'error');
    goToAppLogin.mockReturnValue(false);
    server.store.installed = [notionLost()];
    const { user } = renderPage(<PluginView id="i-notion" />);
    await user.click(await screen.findByRole('button', { name: 'Kết nối lại Notion' }));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.PLUGIN_UNREACHABLE));
    expect(screen.getByRole('button', { name: 'Kết nối lại Notion' })).toBeInTheDocument();
  });

  it('does not take the user away who has left the page meanwhile', async () => {
    let answer = (): void => undefined;
    server.store.onWrite = () => new Promise((resolve) => (answer = resolve));
    server.store.installed = [notionLost()];
    const { user, unmount } = renderPage(<PluginView id="i-notion" />);
    await user.click(await screen.findByRole('button', { name: 'Kết nối lại Notion' }));
    unmount();
    await act(async () => {
      answer();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(goToAppLogin).not.toHaveBeenCalled();
  });
});

describe('the rights of the tools', () => {
  beforeEach(() => {
    server.store.installed = [notionInstalled()];
    server.store.tools = [
      { name: 'search', label: 'Tìm trang', access: 'read' },
      { name: 'create/page', label: 'Tạo trang', access: 'write' },
      { name: 'trash', label: 'Chuyển vào thùng rác', access: 'delete' },
    ];
    server.store.rules = { search: 'auto', 'create/page': 'ask', trash: 'block' };
  });
  const rule = (tool: string) =>
    screen.findByRole('combobox', { name: `Quyền của công cụ ${tool}` });

  it('shows what each tool can do and its right', async () => {
    renderPage(<PluginView id="i-notion" />);
    expect(await rule('Tìm trang')).toHaveDisplayValue('Tự chạy');
    expect(await rule('Tạo trang')).toHaveDisplayValue('Hỏi trước');
    expect(await rule('Chuyển vào thùng rác')).toHaveDisplayValue('Chặn');
    const rows = within(screen.getByRole('region', { name: t.toolRights })).getAllByRole(
      'listitem',
    );
    expect(rows[0]).toHaveTextContent('Chỉ đọc');
    expect(rows[1]).toHaveTextContent('Có thể thay đổi dữ liệu');
    expect(rows[2]).toHaveTextContent('Có thể xoá dữ liệu');
  });

  it('lists the tools without a control while their rights are not known', async () => {
    server.store.rules = null;
    renderPage(<PluginView id="i-notion" />);
    expect(await screen.findByRole('region', { name: t.tools })).toHaveTextContent('Tạo trang');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('saves a change at once', async () => {
    const { user } = renderPage(<PluginView id="i-notion" />);
    await user.selectOptions(await rule('Tạo trang'), 'Tự chạy');
    await waitFor(() => expect(server.store.rules!['create/page']).toBe('auto'));
    expect(apiFetch).toHaveBeenCalledWith('/plugins/i-notion/tools/create%2Fpage', {
      method: 'PUT',
      body: JSON.stringify({ rule: 'auto' }),
    });
    expect(await rule('Tạo trang')).toHaveValue('auto');
  });

  it('takes a refused change back and says so', async () => {
    const error = vi.spyOn(toast, 'error');
    let refuse: (err: unknown) => void = () => undefined;
    server.store.onWrite = () => new Promise((_, reject) => (refuse = reject));
    const { user } = renderPage(<PluginView id="i-notion" />);
    await user.selectOptions(await rule('Tạo trang'), 'Chặn');
    await waitFor(async () => expect(await rule('Tạo trang')).toHaveValue('block'));
    refuse(new ApiError(500, null));
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.INTERNAL));
    await waitFor(async () => expect(await rule('Tạo trang')).toHaveValue('ask'));
  });
});
