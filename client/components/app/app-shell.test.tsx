import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { getNewChatNonce } from '@/lib/new-chat';

const { apiFetch, replace } = vi.hoisted(() => ({ apiFetch: vi.fn(), replace: vi.fn() }));

vi.mock('@/lib/api', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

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

beforeEach(() => {
  apiFetch.mockReset();
  replace.mockReset();
});

describe('AppShell', () => {
  it('shows the email, the uppercase avatar letter and the page content', () => {
    setup();
    expect(screen.getByText('minh.tran@outlook.com')).toBeInTheDocument();
    expect(screen.getByText('M')).toBeInTheDocument();
    expect(screen.getByText('page content')).toBeInTheDocument();
    expect(screen.getByText(messages.app.emptyHistory)).toBeInTheDocument();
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

  it('closes the drawer with the close button', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: messages.app.closeHistory }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('logs out with POST /auth/logout and then replaces to /login', async () => {
    apiFetch.mockResolvedValueOnce(undefined);
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    expect(apiFetch).toHaveBeenCalledWith('/auth/logout', { method: 'POST' });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
  });

  it('fails closed: stays, shows an alert and allows a retry when logout fails', async () => {
    apiFetch.mockRejectedValueOnce(new Error('network'));
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.app.logoutFailed);
    expect(replace).not.toHaveBeenCalled();

    apiFetch.mockResolvedValueOnce(undefined);
    await u.click(screen.getByRole('button', { name: messages.app.logout }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('closes the drawer when a link inside it is activated', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: messages.app.openHistory }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('link', { name: messages.app.newChat }));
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
