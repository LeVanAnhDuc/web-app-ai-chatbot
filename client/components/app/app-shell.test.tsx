import { QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import messages from '@/messages/vi.json';
import { getNewChatNonce } from '@/lib/new-chat';

const { apiFetch, replace, pathname } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  pathname: { value: '/' },
}));

vi.mock('@/lib/api', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname.value,
}));

import { AppShell } from './app-shell';

const user = { id: '1', email: 'minh.tran@outlook.com' };

function setup() {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <AppShell user={user}>
        <p>page content</p>
      </AppShell>
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null });
}

let conversations: { id: string; title: string; lastMessageAt: string }[];
let auth: Mock<(path: string, init?: RequestInit) => Promise<unknown>>;

beforeEach(() => {
  conversations = [];
  auth = vi.fn<(path: string, init?: RequestInit) => Promise<unknown>>();
  auth.mockResolvedValue(undefined);
  replace.mockReset();
  pathname.value = '/';
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // The list fetches on mount; auth calls go to `auth` so tests can queue results for them.
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string, init?: RequestInit) =>
    path.startsWith('/conversations')
      ? Promise.resolve({ items: conversations, nextCursor: null })
      : auth(path, init),
  );
});

afterEach(async () => {
  // Unmount now and let the provider's deferred cache clear run, so it cannot fire inside
  // the next test's `clear` spy.
  cleanup();
  await new Promise((r) => setTimeout(r, 0));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AppShell', () => {
  it('shows the email, the uppercase avatar letter and the page content', async () => {
    setup();
    expect(screen.getByText('minh.tran@outlook.com')).toBeInTheDocument();
    expect(screen.getByText('M')).toBeInTheDocument();
    expect(screen.getByText('page content')).toBeInTheDocument();
    expect(await screen.findByText(messages.app.emptyHistory)).toBeInTheDocument();
  });

  it('lists conversations in the sidebar and in the drawer, and a drawer row closes it', async () => {
    conversations = [{ id: 'a', title: 'Câu hỏi A', lastMessageAt: new Date().toISOString() }];
    const u = setup();
    expect(await screen.findByRole('link', { name: 'Câu hỏi A' })).toHaveAttribute('href', '/c/a');
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(await within(dialog).findByRole('link', { name: 'Câu hỏi A' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('selects "new chat" only on / and the open conversation on /c/<id>', async () => {
    conversations = [{ id: 'a', title: 'Câu hỏi A', lastMessageAt: new Date().toISOString() }];
    pathname.value = '/c/a';
    setup();
    const open = await screen.findByRole('link', { name: 'Câu hỏi A' });
    expect(open).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: messages.app.newChat })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('marks "new chat" as the current page on /', async () => {
    setup();
    expect(screen.getByRole('link', { name: messages.app.newChat })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await screen.findByText(messages.app.emptyHistory);
  });

  it('does not touch the API for history after the logout POST (the list is still mounted)', async () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear');
    const u = setup();
    await screen.findByText(messages.app.emptyHistory);
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    await new Promise((r) => setTimeout(r, 50));
    const paths = apiFetch.mock.calls.map(([path]) => path as string);
    const logoutAt = paths.indexOf('/auth/logout');
    expect(logoutAt).toBeGreaterThan(-1);
    expect(paths.slice(logoutAt + 1).filter((p) => p.startsWith('/conversations'))).toEqual([]);
    // Not cleared while observers are live; replace is not preceded by a clear.
    expect(clear).not.toHaveBeenCalled();
  });

  it('drops the cache when the provider unmounts (a new login mounts a fresh one)', async () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear');
    setup();
    await screen.findByText(messages.app.emptyHistory);
    expect(clear).not.toHaveBeenCalled();
    cleanup();
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
  });

  it('keeps the cache when logout fails', async () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear');
    auth.mockRejectedValueOnce(new Error('network'));
    const u = setup();
    await screen.findByText(messages.app.emptyHistory);
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    await screen.findByRole('alert');
    expect(clear).not.toHaveBeenCalled();
  });

  it('opens the history drawer from the menu button and returns focus to it on Escape', async () => {
    const u = setup();
    const menu = screen.getByRole('button', { name: messages.app.openHistory });
    await u.click(menu);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(messages.app.newChat)).toBeInTheDocument();
    await u.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(menu).toHaveFocus();
  });

  it('Escape in a rename input inside the drawer cancels the rename and keeps the drawer open', async () => {
    conversations = [{ id: 'a', title: 'Câu hỏi A', lastMessageAt: new Date().toISOString() }];
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('link', { name: 'Câu hỏi A' });
    await u.click(within(dialog).getByRole('button', { name: messages.app.rowMenu }));
    await u.click(await screen.findByRole('menuitem', { name: messages.app.rename }));
    const input = await within(dialog).findByRole('textbox', { name: messages.app.renameLabel });
    await u.keyboard('{Escape}');
    expect(input).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // With no rename open, Escape closes the drawer as before.
    await u.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('closes the drawer with the close button', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: messages.app.closeHistory }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('logs out with POST /auth/logout and then replaces to /login', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    expect(apiFetch).toHaveBeenCalledWith('/auth/logout', { method: 'POST' });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
  });

  it('fails closed: stays, shows an alert and allows a retry when logout fails', async () => {
    auth.mockRejectedValueOnce(new Error('network'));
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.app.logoutFailed);
    expect(replace).not.toHaveBeenCalled();

    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(auth).toHaveBeenCalledTimes(2);
  });

  it('closes the drawer when a link inside it is activated', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('link', { name: messages.app.newChat }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('has a search row under "new chat" that opens the search dialog', async () => {
    const u = setup();
    const row = screen.getByRole('button', { name: messages.search.open });
    expect(screen.getByRole('link', { name: messages.app.newChat }).nextElementSibling).toBe(row);
    await u.click(row);
    expect(await screen.findByRole('dialog', { name: messages.search.title })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: messages.search.label })).toHaveFocus();
    await u.keyboard('{Escape}');
    await waitFor(() => expect(row).toHaveFocus());
  });

  it('opening a search result from the drawer closes the drawer too; Esc closes only the search', async () => {
    conversations = [{ id: 'a', title: 'Câu hỏi A', lastMessageAt: new Date().toISOString() }];
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const drawer = await screen.findByRole('dialog', { name: messages.app.historyTitle });
    const row = within(drawer).getByRole('button', { name: messages.search.open });
    await u.click(row);
    await screen.findByRole('combobox');
    await u.keyboard('{Escape}');
    await waitFor(() => expect(row).toHaveFocus());
    expect(drawer).toBeInTheDocument();

    await u.click(row);
    await u.click(await screen.findByRole('option', { name: /Câu hỏi A/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('bumps the new-chat nonce from the sidebar link and from the drawer link', async () => {
    const u = setup();
    const before = getNewChatNonce();
    // The desktop sidebar and the drawer both render a "new chat" link.
    await u.click(screen.getAllByRole('link', { name: messages.app.newChat })[0]);
    expect(getNewChatNonce()).toBe(before + 1);

    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('link', { name: messages.app.newChat }));
    expect(getNewChatNonce()).toBe(before + 2);
  });
});
