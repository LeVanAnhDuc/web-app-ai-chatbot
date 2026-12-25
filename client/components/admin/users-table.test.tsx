import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdminUserPage, AdminUserRow } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', async () => ({
  useSearchParams: (await import('./test-utils')).useUrlParams,
}));

import { ApiError } from '@/lib/api';
import { renderAdmin } from './test-utils';
import { UsersTable } from './users-table';

const t = messages.admin;
let accounts: AdminUserRow[];
const account = (i: number): AdminUserRow => ({
  id: `id-${i}`,
  email: `u${String(i).padStart(3, '0')}@example.com`,
  role: i === 1 ? 'admin' : 'user',
  tokensToday: i * 1000,
});

/** What the server answers, page by page. */
function answer(path: string): AdminUserPage {
  const qs = new URL(path, 'http://x').searchParams;
  const [page, size] = [Number(qs.get('page')), Number(qs.get('size'))];
  const found = accounts.filter((a) => a.email.includes(qs.get('q') ?? ''));
  return { items: found.slice((page - 1) * size, page * size), total: found.length };
}

const open = (search = '') => {
  window.history.pushState(null, '', `/admin?tab=users${search}`);
  return renderAdmin(() => <UsersTable />);
};
beforeEach(() => {
  accounts = Array.from({ length: 134 }, (_, i) => account(i + 1));
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) => answer(path));
});
afterEach(() => vi.useRealTimers());

const asked = () => apiFetch.mock.calls.map(([path]) => path);
const url = () => window.location.search;
const row = (i: number) => screen.findByRole('link', { name: account(i).email });
const box = () => screen.getByRole('searchbox', { name: t.searchUsers });
const button = (name: string) => screen.getByRole('button', { name });

describe('UsersTable', () => {
  it('shows each account with its role and tokens, and nothing else', async () => {
    open();
    await row(1);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      t.columnEmail,
      t.columnRole,
      t.columnToday,
    ]);
    const cells = (i: number) =>
      within(screen.getAllByRole('row')[i])
        .getAllByRole('cell')
        .map((c) => c.textContent);
    expect(cells(1)).toEqual(['u001@example.com', 'Admin', '1.000']);
    expect(cells(2)).toEqual(['u002@example.com', 'Người dùng', '2.000']);
    expect(screen.getByRole('status')).toHaveTextContent('1–25 trên 134');
    expect(asked()).toEqual(['/admin/users?page=1&size=25']);
  });

  it('reads q, page and size from the URL', async () => {
    open('&q=u0&page=2&size=50');
    await row(51);
    expect(box()).toHaveValue('u0');
    expect(button('Trang 2')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('combobox')).toHaveValue('50');
    expect(asked()).toEqual(['/admin/users?page=2&size=50&q=u0']);
  });

  it('falls back to the defaults for a page or size that is no such thing', async () => {
    open('&page=1.5&size=10');
    await row(1);
    expect(asked()).toEqual(['/admin/users?page=1&size=25']);
  });

  it('puts the page in the URL as a step back can undo, and leaves page 1 out', async () => {
    const { user } = open();
    await row(1);
    const before = window.history.length;
    await user.click(button('Trang 2'));
    await row(26);
    expect(url()).toBe('?tab=users&page=2');
    expect(window.history.length).toBe(before + 1);
    act(() => window.history.back());
    await row(1);
    expect(url()).toBe('?tab=users');
    await user.click(button(t.pageNext));
    await row(26);
    await user.click(button(t.pagePrevious));
    await waitFor(() => expect(url()).toBe('?tab=users'));
  });

  it('goes to page 1 with another page size, and leaves the default size out', async () => {
    const { user } = open('&page=3');
    await row(51);
    await user.selectOptions(screen.getByRole('combobox'), '100');
    await row(100);
    expect(url()).toBe('?tab=users&size=100');
    await user.selectOptions(screen.getByRole('combobox'), '25');
    await waitFor(() => expect(url()).toBe('?tab=users'));
  });

  it('searches 300ms after the last key, on page 1, in the same history entry', async () => {
    vi.useFakeTimers();
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    open('&page=3');
    await tick(0);
    const before = window.history.length;
    fireEvent.change(box(), { target: { value: 'u00' } });
    await tick(200);
    fireEvent.change(box(), { target: { value: 'u001' } });
    await tick(299);
    expect(asked()).toHaveLength(1);
    expect(url()).toBe('?tab=users&page=3');
    await tick(1);
    expect(url()).toBe('?tab=users&q=u001');
    expect(window.history.length).toBe(before);
    expect(asked().slice(1)).toEqual(['/admin/users?page=1&size=25&q=u001']);
    fireEvent.change(box(), { target: { value: '' } });
    await tick(300);
    expect(url()).toBe('?tab=users');
  });

  it('the box follows the URL when that changes by itself', async () => {
    const { user } = open('&q=u00');
    await row(1);
    await user.type(box(), '9');
    act(() => window.history.replaceState(null, '', '/admin?tab=users&q=u01'));
    expect(box()).toHaveValue('u01');
    await row(10);
    await new Promise((r) => setTimeout(r, 350));
    expect(url()).toBe('?tab=users&q=u01');
  });

  it('keeps what is typed while the search before it goes into the URL', async () => {
    vi.useFakeTimers();
    open();
    fireEvent.change(box(), { target: { value: 'u0' } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.change(box(), { target: { value: 'u01' } });
    expect(box()).toHaveValue('u01');
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(url()).toBe('?tab=users&q=u01');
  });

  it('a page past the end becomes the last page', async () => {
    open('&page=99');
    await row(134);
    expect(url()).toBe('?tab=users&page=6');
    expect(button(t.pageNext)).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('126–134 trên 134');
  });

  it('keeps the old rows while the next page loads, marked as busy', async () => {
    const { user } = open();
    await row(1);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'false');
    let done = () => {};
    apiFetch.mockImplementation(
      (path: string) => new Promise((resolve) => (done = () => resolve(answer(path)))),
    );
    await user.click(button('Trang 2'));
    expect(button('Trang 2')).toHaveAttribute('aria-current', 'page');
    expect(await row(1)).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    // Still the rows on screen, not the ones asked for.
    expect(screen.getByRole('status')).toHaveTextContent('1–25 trên 134');
    await act(async () => done());
    await row(26);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('26–50 trên 134');
  });

  it('says so when no account matches', async () => {
    open('&q=nobody');
    expect(await screen.findByText(/“nobody”/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(t.usersRangeNone);
  });

  it('names the search that found nothing while the next one loads', async () => {
    vi.useFakeTimers();
    const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    open('&q=nobody');
    await tick(10);
    const block = () => screen.getByText(/“nobody”/).closest('[aria-busy]');
    expect(block()).toHaveAttribute('aria-busy', 'false');
    apiFetch.mockImplementation(() => new Promise(() => {}));
    fireEvent.change(box(), { target: { value: 'u001' } });
    await tick(310);
    expect(url()).toBe('?tab=users&q=u001');
    expect(block()).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/“u001”/)).toBeNull();
  });

  it('keeps the pager usable when a page fails to load', async () => {
    const { user } = open();
    await row(1);
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    await user.click(button('Trang 2'));
    expect(await screen.findByText(t.usersLoadFailed)).toBeInTheDocument();
    await user.click(button('Trang 3'));
    await row(51);
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    await user.click(button('Trang 4'));
    expect(await screen.findByText(t.usersLoadFailed)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox'), '50');
    await row(50);
    expect(url()).toBe('?tab=users&size=50');
  });

  /** The pager names this page and no other, and says nothing about how many there are. */
  const expectOnlyPage = (page: number) => {
    const pager = within(screen.getByRole('navigation', { name: t.pager }));
    expect(pager.queryByText(/\//)).toBeNull();
    const names = pager.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual([t.pagePrevious, `Trang ${page}`, t.pageNext]);
    expect(button(t.pageNext)).toHaveAttribute('aria-disabled', 'true');
  };

  it('does not claim a number of pages before the first answer', async () => {
    let done = () => {};
    apiFetch.mockImplementation(
      (path: string) => new Promise((resolve) => (done = () => resolve(answer(path)))),
    );
    open();
    expectOnlyPage(1);
    expect(button(t.pagePrevious)).toHaveAttribute('aria-disabled', 'true');
    await act(async () => done());
    expect(await screen.findByText('1 / 6')).toBeInTheDocument();
  });

  it('can go back from a first page that fails to load, its number of pages unknown', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = open('&page=3');
    expect(await screen.findByText(t.usersLoadFailed)).toBeInTheDocument();
    expectOnlyPage(3);
    await user.click(button(t.pagePrevious));
    await row(26);
    expect(screen.getByText('2 / 6')).toBeInTheDocument();
  });

  it('forgets the number of pages with a new search, pending or failed', async () => {
    const { user } = open();
    await row(1);
    let fail = () => {};
    apiFetch.mockImplementation(
      () => new Promise((_, reject) => (fail = () => reject(new ApiError(500, null)))),
    );
    await user.type(box(), 'u00');
    await waitFor(() => expect(url()).toBe('?tab=users&q=u00'));
    expectOnlyPage(1);
    await act(async () => fail());
    expect(await screen.findByText(t.usersLoadFailed)).toBeInTheDocument();
    expectOnlyPage(1);
  });

  it('has one link per row, and a click anywhere on the row follows it', async () => {
    const { user } = open();
    const link = await row(2);
    expect(link).toHaveAttribute('href', '/admin/users/id-2');
    const tr = link.closest('tr')!;
    expect(within(tr).getAllByRole('link')).toHaveLength(1);
    box().focus();
    await user.tab();
    expect(await row(1)).toHaveFocus();
    const followed = vi.fn((e: Event) => e.preventDefault());
    link.addEventListener('click', followed);
    await user.click(within(tr).getByText('2.000'));
    expect(followed).toHaveBeenCalledTimes(1);
    await user.click(link);
    expect(followed).toHaveBeenCalledTimes(2);
  });

  it('offers a retry when loading fails, and says when the role is gone', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user, qc } = open();
    expect(await screen.findByText(t.usersLoadFailed)).toBeInTheDocument();
    await user.click(button(messages.settings.retry));
    await row(1);
    apiFetch.mockRejectedValue(new ApiError(404, null));
    await act(() => qc.invalidateQueries());
    expect(await screen.findByText(t.accessLost)).toBeInTheDocument();
  });
});
