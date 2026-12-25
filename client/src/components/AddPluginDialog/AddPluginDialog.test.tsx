import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorCode } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const { apiFetch, push, goToAppLogin } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  goToAppLogin: vi.fn(),
}));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('@/libs/appLogin', async (orig) => ({
  ...(await orig<typeof import('@/libs/appLogin')>()),
  goToAppLogin,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { ApiError } from '@/libs/api';
import { CUSTOM_LOGIN_URL, CUSTOM_URL, fakePlugins } from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { AddPluginDialog } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;
let toastError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  server = fakePlugins();
  server.store.authorizationUrl = undefined;
  push.mockReset();
  goToAppLogin.mockReset().mockReturnValue(true);
  apiFetch.mockReset().mockImplementation(server.fetch);
  toastError = vi.spyOn(toast, 'error');
});
afterEach(() => vi.restoreAllMocks());

const name = () => screen.getByRole('textbox', { name: t.nameLabel });
const address = () => screen.getByRole('textbox', { name: t.addressLabel });
const submit = () => screen.getByRole('button', { name: t.addSubmit });
const posts = () => apiFetch.mock.calls.filter(([, init]) => init?.method === 'POST');

function setup() {
  const onClose = vi.fn();
  return { onClose, ...renderPage(<AddPluginDialog onClose={onClose} />) };
}
type User = ReturnType<typeof setup>['user'];

async function fill(user: User, itsName = 'Kho nội bộ', itsAddress = CUSTOM_URL) {
  await user.type(name(), itsName);
  await user.type(address(), itsAddress);
}

/** Holds the next request until it is let go. */
function hold() {
  let go = (): void => undefined;
  server.store.onWrite = () => new Promise((resolve) => (go = resolve));
  return () => act(async () => go());
}

describe('the form', () => {
  it('says what can be added and that it is not checked', () => {
    setup();
    const dialog = screen.getByRole('dialog', { name: t.addByAddress });
    expect(address()).toHaveAccessibleDescription(
      'Phải bắt đầu bằng https://. Không dùng được loại chạy bằng lệnh trên máy.',
    );
    expect(dialog).toHaveTextContent('Ứng dụng này chưa được kiểm duyệt');
    expect(dialog).toHaveTextContent('mọi công cụ của nó đều hỏi bạn trước khi chạy.');
    expect(name()).toHaveFocus();
  });

  it('sends once on Enter, is locked while it connects, then opens the page of the app', async () => {
    const go = hold();
    const { user, onClose } = setup();
    await fill(user);
    await user.keyboard('{Enter}{Enter}');
    const busy = screen.getByRole('button', { name: 'Đang kết nối…' });
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Đang kết nối…');
    await user.click(busy);
    for (const field of [name(), address()]) expect(field).toHaveAttribute('readonly');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: t.cancel })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(posts()).toEqual([
      [
        '/plugins',
        { method: 'POST', body: JSON.stringify({ name: 'Kho nội bộ', url: CUSTOM_URL }) },
      ],
    ]);
    await go();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/plugins/i-custom'));
    expect(push).toHaveBeenCalledTimes(1);
    expect(goToAppLogin).not.toHaveBeenCalled();
  });

  it('does not open the page for a user who has gone elsewhere meanwhile', async () => {
    const go = hold();
    const { user, unmount } = setup();
    await fill(user);
    await user.keyboard('{Enter}');
    unmount();
    await go();
    expect(push).not.toHaveBeenCalled();
  });

  it('asks for what is missing without a request; the first wrong field has the focus', async () => {
    const { user } = setup();
    await user.click(submit());
    expect(name()).toHaveAccessibleDescription(messages.errors.REQUIRED);
    expect(address()).toHaveAccessibleDescription(messages.errors.REQUIRED);
    expect(name()).toHaveFocus();
    await user.type(name(), 'a');
    expect(name()).not.toHaveAttribute('aria-invalid');
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('counts the letters of a name as they are seen, and says how many it may have', async () => {
    const { user } = setup();
    await fill(user, '🎉'.repeat(61));
    await user.keyboard('{Enter}');
    expect(name()).toHaveAccessibleDescription('Tên dài từ 1 đến 60 ký tự.');
    expect(posts()).toEqual([]);
    fireEvent.change(name(), { target: { value: ` ${'🎉'.repeat(60)} ` } });
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it('puts what the server says about a field at that field', async () => {
    server.store.onWrite = () =>
      Promise.reject(
        new ApiError(400, { code: 'VALIDATION_FAILED', fields: { url: 'URL_INVALID' } }),
      );
    const { user } = setup();
    await fill(user, 'Kho', 'http://kho.example/mcp');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(address()).toHaveAccessibleDescription(messages.errors.URL_INVALID));
    expect(address()).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(address()).toHaveValue('http://kho.example/mcp');
  });

  it.each<[ErrorCode, string]>([
    ['PLUGIN_UNREACHABLE', messages.errors.PLUGIN_UNREACHABLE],
    ['PLUGIN_NOT_MCP', messages.errors.PLUGIN_NOT_MCP],
    ['PLUGIN_AUTH_UNSUPPORTED', messages.errors.PLUGIN_AUTH_UNSUPPORTED],
    ['PLUGIN_TOOLS_LIMIT', messages.errors.PLUGIN_TOOLS_LIMIT],
    ['RATE_LIMITED', messages.errors.RATE_LIMITED],
    ['LIMIT_REACHED', 'Bạn đã cài đủ 20 ứng dụng. Gỡ bớt rồi thử lại.'],
  ])('%s: says so above the buttons and keeps what was typed', async (code, sentence) => {
    server.store.onWrite = () => Promise.reject(new ApiError(502, { code }));
    const { user, onClose } = setup();
    await fill(user);
    await user.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(sentence);
    expect(name()).toHaveValue('Kho nội bộ');
    expect(address()).toHaveValue(CUSTOM_URL);
    expect(submit()).toHaveFocus();
    // Not in a toast, which could outlive the dialog.
    expect(toastError).not.toHaveBeenCalled();

    server.store.onWrite = async () => undefined;
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/plugins/i-custom'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes with Escape and "Huỷ"', async () => {
    const { user, onClose } = setup();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: t.cancel }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('never shows the address in that of the page', async () => {
    const before = window.location.href;
    const { user } = setup();
    await fill(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(window.location.href).toBe(before);
    expect(JSON.stringify(push.mock.calls)).not.toContain('kho-example');
  });
});

describe('the login', () => {
  beforeEach(() => {
    server.store.authorizationUrl = CUSTOM_LOGIN_URL;
  });

  async function toLogin() {
    const s = setup();
    await fill(s.user);
    await s.user.keyboard('{Enter}');
    await screen.findByRole('dialog', { name: 'Bạn sẽ đăng nhập tại login.kho-example.com:8443' });
    return s;
  }

  it('shows where it leads and leaves only when the user goes on', async () => {
    const { user, onClose } = await toLogin();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleDescription(t.loginNotice);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    // The focus is still in the dialog, but on no button: an Enter too many does nothing.
    await waitFor(() => expect(dialog).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(goToAppLogin).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: t.continue }));
    expect(goToAppLogin).toHaveBeenCalledWith(CUSTOM_LOGIN_URL);
    const busy = screen.getByRole('button', { name: t.openingLogin });
    await user.click(busy);
    expect(goToAppLogin).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    // The first load of a page is no way back to it.
    fireEvent(window, Object.assign(new Event('pageshow'), { persisted: false }));
    expect(onClose).not.toHaveBeenCalled();
    // "Back" from the login: the page is as it was left, but its login works only once.
    fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('"Để sau" and Escape stay here', async () => {
    const { user, onClose } = await toLogin();
    await user.click(screen.getByRole('button', { name: t.later }));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(goToAppLogin).not.toHaveBeenCalled();
  });

  it('an address that is not followed is not offered either', async () => {
    server.store.authorizationUrl = 'javascript:alert(1)';
    const { user } = setup();
    await fill(user);
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Đã thêm ứng dụng nhưng chưa mở được trang đăng nhập của nó. Bạn có thể kết nối lại từ mục “Đã cài”.',
    );
    expect(screen.queryByRole('button', { name: t.continue })).not.toBeInTheDocument();
  });
});
