import { screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, goToAppLogin, push } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  goToAppLogin: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/libs/appLogin', () => ({ goToAppLogin }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { fakePlugins, LOGIN_URL, notionPackage } from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { CatalogPluginView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  push.mockReset();
  goToAppLogin.mockReset().mockReturnValue(true);
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});
afterEach(() => vi.restoreAllMocks());

describe('CatalogPluginView', () => {
  it('says what the app does, where it connects and where the data goes', async () => {
    renderPage(<CatalogPluginView id="context7" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Context7' })).toBeInTheDocument();
    expect(screen.getByText('mcp.context7.com')).toBeInTheDocument();
    expect(screen.getByText('AI tìm thư viện bạn đang hỏi.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Khi dùng, nội dung AI cần sẽ được gửi tới Context7, và dữ liệu Context7 trả về sẽ được gửi tới model bạn đang chọn.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(t.askNote, { exact: false })).not.toBeInTheDocument();
    const tools = screen.getByRole('region', { name: t.tools });
    expect(tools).toHaveTextContent('Tìm thư viện');
    expect(tools).toHaveTextContent(t.readOnly);
    expect(screen.getByRole('link', { name: t.title })).toHaveAttribute('href', '/plugins');
  });

  it('lists the skills it brings, above the tools; nothing when there are none', async () => {
    server.store.packages[0].skills = [
      { id: 'context7:tra-tai-lieu', description: 'Tra tài liệu rồi trả lời' },
    ];
    const { unmount } = renderPage(<CatalogPluginView id="context7" />);
    const skills = await screen.findByRole('region', { name: 'Skill trong gói' });
    expect(skills).toHaveTextContent('/context7:tra-tai-lieu');
    expect(skills).toHaveTextContent('Tra tài liệu rồi trả lời');
    const tools = screen.getByRole('region', { name: t.tools });
    expect(skills.compareDocumentPosition(tools)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    unmount();
    renderPage(<CatalogPluginView id="deepwiki" />);
    await screen.findByRole('region', { name: t.tools });
    expect(screen.queryByRole('region', { name: 'Skill trong gói' })).toBeNull();
  });

  it('installs, then leads to the installed app', async () => {
    const { user } = renderPage(<CatalogPluginView id="context7" />);
    await user.click(await screen.findByRole('button', { name: 'Cài Context7' }));
    expect(await screen.findByText(t.installed)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.manage })).toHaveAttribute(
      'href',
      '/plugins/i-context7',
    );
  });

  it('says when there is no such app', async () => {
    renderPage(<CatalogPluginView id="nope" />);
    expect(await screen.findByRole('heading', { name: t.goneTitle })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.goneAction })).toHaveAttribute('href', '/plugins');
  });

  it('a failure is not "gone": it offers a retry', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = renderPage(<CatalogPluginView id="context7" />);
    expect(await screen.findByText(t.oneLoadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByRole('heading', { name: 'Context7' })).toBeInTheDocument();
  });
});

describe('an app that needs a login', () => {
  beforeEach(() => {
    server.store.packages = [notionPackage()];
  });
  const button = () => screen.findByRole('button', { name: 'Cài và đăng nhập Notion' });

  it('says that the AI asks first', async () => {
    renderPage(<CatalogPluginView id="notion" />);
    expect(
      await screen.findByText('Mặc định, AI hỏi trước khi tạo, sửa hoặc xoá.', { exact: false }),
    ).toBeInTheDocument();
  });

  it('installs it, then sends the browser to the login, once', async () => {
    const { user } = renderPage(<CatalogPluginView id="notion" />);
    await user.click(await button());
    await waitFor(() => expect(goToAppLogin).toHaveBeenCalledWith(LOGIN_URL));
    // Until the browser has left: nothing else to press meanwhile.
    const busy = screen.getByRole('button', { name: 'Đang mở trang đăng nhập Notion' });
    await user.click(busy);
    expect(goToAppLogin).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link', { name: t.manage })).not.toBeInTheDocument();
    expect(apiFetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([
      ['/plugins', { method: 'POST', body: JSON.stringify({ catalogId: 'notion' }) }],
    ]);
  });

  it('opens the app when it turns out to be connected already', async () => {
    server.store.authorizationUrl = undefined;
    const { user } = renderPage(<CatalogPluginView id="notion" />);
    await user.click(await button());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/plugins/i-notion'));
    expect(goToAppLogin).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError(502, { code: 'PLUGIN_UNREACHABLE' }), messages.errors.PLUGIN_UNREACHABLE],
    [
      new ApiError(409, { code: 'LIMIT_REACHED' }),
      'Bạn đã cài đủ 20 ứng dụng. Gỡ bớt rồi thử lại.',
    ],
  ])('says why it failed and can be tried again (%s)', async (err, message) => {
    const error = vi.spyOn(toast, 'error');
    server.store.onWrite = () => Promise.reject(err);
    const { user } = renderPage(<CatalogPluginView id="notion" />);
    await user.click(await button());
    await waitFor(() => expect(error).toHaveBeenCalledWith(message));
    expect(await button()).toBeInTheDocument();
  });
});
