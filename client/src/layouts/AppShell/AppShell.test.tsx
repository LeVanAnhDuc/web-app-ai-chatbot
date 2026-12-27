import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import messages from '@/locales/vi';
import { getNewChatNonce } from '@/hooks/useNewChat';
import type { PublicUser } from '@ai-chatbot/shared';

const { apiFetch, replace, pathname } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  replace: vi.fn(),
  pathname: { value: '/' },
}));

vi.mock('@/libs/api', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname.value,
}));

import { SignedIn } from '@/layouts/SignedIn';
import { AppShell } from './index';

const user = { id: '1', email: 'minh.tran@outlook.com', role: 'user' as const };

function setup(as: PublicUser = user) {
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <SignedIn>
        <AppShell user={as}>
          <p>page content</p>
        </AppShell>
      </SignedIn>
    </NextIntlClientProvider>,
  );
  return userEvent.setup({ delay: null });
}

const account = () => screen.getByRole('button', { name: `Tài khoản ${user.email}` });

/** The sidebar's row; the top bar has a link of the same name for small screens. */
const newChatRow = () =>
  within(screen.getByRole('navigation')).getByRole('link', { name: messages.app.newChat });

async function logout(u: ReturnType<typeof userEvent.setup>) {
  await u.click(account());
  await u.click(await screen.findByRole('menuitem', { name: messages.app.logout }));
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
  it('shows the email, its two initials and the page content', async () => {
    setup();
    expect(screen.getByText('minh.tran@outlook.com')).toBeInTheDocument();
    expect(screen.getByText('MT')).toBeInTheDocument();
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
    expect(newChatRow()).not.toHaveAttribute('aria-current');
  });

  it('marks "new chat" as the current page on /', async () => {
    setup();
    expect(newChatRow()).toHaveAttribute('aria-current', 'page');
    await screen.findByText(messages.app.emptyHistory);
  });

  it('has a "Project" row under the search, selected on the project pages', async () => {
    const row = () =>
      within(screen.getByRole('navigation')).getByRole('link', { name: messages.projects.title });
    setup();
    expect(screen.getByRole('button', { name: messages.search.open }).nextElementSibling).toBe(
      row(),
    );
    expect(row()).toHaveAttribute('href', '/projects');
    expect(row()).not.toHaveAttribute('aria-current');
    for (const path of ['/projects', '/projects/p1']) {
      cleanup();
      pathname.value = path;
      setup();
      expect(row()).toHaveAttribute('aria-current', 'page');
      expect(newChatRow()).not.toHaveAttribute('aria-current');
    }
  });

  it('has an "Ứng dụng" row under "Project", selected on every page of the apps', async () => {
    const link = (name: string) =>
      within(screen.getByRole('navigation')).getByRole('link', { name });
    const row = () => link(messages.plugins.title);
    setup();
    expect(link(messages.projects.title).nextElementSibling).toBe(row());
    expect(row()).toHaveAttribute('href', '/plugins');
    expect(row()).not.toHaveAttribute('aria-current');
    for (const path of ['/plugins', '/plugins/p1', '/plugins/catalog/context7']) {
      cleanup();
      pathname.value = path;
      setup();
      expect(row()).toHaveAttribute('aria-current', 'page');
      expect(link(messages.projects.title)).not.toHaveAttribute('aria-current');
    }
  });

  it('does not touch the API for history after the logout POST (the list is still mounted)', async () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear');
    const u = setup();
    await screen.findByText(messages.app.emptyHistory);
    await logout(u);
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
    await logout(u);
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
    await logout(u);
    expect(apiFetch).toHaveBeenCalledWith('/auth/logout', { method: 'POST' });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
  });

  it('fails closed: stays, shows an alert and allows a retry when logout fails', async () => {
    auth.mockRejectedValueOnce(new Error('network'));
    const u = setup();
    await logout(u);
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.app.logoutFailed);
    expect(replace).not.toHaveBeenCalled();

    await logout(u);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(auth).toHaveBeenCalledTimes(2);
  });

  it('has a new-chat button in the top bar below 1024px that always gives a fresh chat', async () => {
    const u = setup();
    const button = within(screen.getByRole('banner')).getByRole('link', {
      name: messages.app.newChat,
    });
    expect(button).toHaveAttribute('href', '/');
    expect(button.className).toContain('lg:hidden');
    const before = getNewChatNonce();
    await u.click(button);
    expect(getNewChatNonce()).toBe(before + 1);
  });

  it.each(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'])(
    'a new-chat click with %s opens elsewhere and leaves this chat alone',
    async (key) => {
      setup();
      const before = getNewChatNonce();
      const links = screen.getAllByRole('link', { name: messages.app.newChat });
      expect(links).toHaveLength(2);
      for (const link of links) fireEvent.click(link, { [key]: true });
      expect(getNewChatNonce()).toBe(before);
    },
  );

  it('opens the account menu from the footer row: email, settings, divider, log out', async () => {
    const u = setup();
    expect(account()).toHaveAttribute('aria-haspopup', 'menu');
    await u.click(account());
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText(user.email)).toBeInTheDocument();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual([messages.app.settings, messages.app.logout]);
    expect(within(menu).getByRole('separator')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: messages.app.settings })).toHaveAttribute(
      'href',
      '/settings',
    );
  });

  it('offers "Quản trị" to an admin only', async () => {
    const u = setup({ ...user, role: 'admin' });
    await u.click(account());
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: messages.app.admin })).toHaveAttribute(
      'href',
      '/admin',
    );
  });

  it('going to the settings from the drawer closes it', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: /Tài khoản/ }));
    await u.click(await screen.findByRole('menuitem', { name: messages.app.settings }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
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
    expect(newChatRow().nextElementSibling).toBe(row);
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
