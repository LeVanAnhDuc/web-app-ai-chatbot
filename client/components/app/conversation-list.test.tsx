import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch, pathname } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  pathname: { value: '/' },
}));

vi.mock('@/lib/api', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ replace: vi.fn() }),
}));

import { ConversationList } from './conversation-list';

const NOW = new Date('2026-12-21T05:00:00.000Z');
const row = (id: string, title: string, at = '2026-12-21T04:00:00.000Z') => ({
  id,
  title,
  lastMessageAt: at,
});

let observers: { cb: IntersectionObserverCallback; el: Element | null }[] = [];

beforeEach(() => {
  observers = [];
  pathname.value = '/';
  apiFetch.mockReset();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      entry: { cb: IntersectionObserverCallback; el: Element | null };
      constructor(cb: IntersectionObserverCallback) {
        this.entry = { cb, el: null };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.el = el;
      }
      unobserve() {}
      disconnect() {
        this.entry.el = null;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(onNavigate?: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={client}>
        <ConversationList onNavigate={onNavigate} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return { client, user: userEvent.setup({ delay: null }) };
}

function intersect() {
  const live = observers.filter((o) => o.el);
  act(() => {
    live.forEach((o) => o.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as never));
  });
}

describe('ConversationList', () => {
  it('shows 3 skeleton rows while loading', () => {
    apiFetch.mockReturnValue(new Promise(() => {}));
    setup();
    expect(screen.getAllByTestId('conversation-skeleton')).toHaveLength(3);
  });

  it('shows the error with a retry that refetches', async () => {
    apiFetch.mockRejectedValueOnce(new Error('boom'));
    const { user } = setup();
    expect(await screen.findByText(messages.app.historyLoadFailed)).toBeInTheDocument();
    apiFetch.mockResolvedValueOnce({ items: [row('a', 'Câu hỏi A')], nextCursor: null });
    await user.click(screen.getByRole('button', { name: messages.app.historyRetry }));
    expect(await screen.findByText('Câu hỏi A')).toBeInTheDocument();
    expect(screen.queryByText(messages.app.historyLoadFailed)).not.toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    apiFetch.mockResolvedValue({ items: [], nextCursor: null });
    setup();
    expect(await screen.findByText(messages.app.emptyHistory)).toBeInTheDocument();
  });

  it('gives heading ids that stay unique when two lists are mounted (desktop + drawer)', async () => {
    apiFetch.mockResolvedValue({ items: [row('a', 'Hôm nay A')], nextCursor: null });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <QueryClientProvider client={client}>
          <ConversationList />
          <ConversationList />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    await screen.findAllByText('Hôm nay A');
    const ids = screen.getAllByRole('heading').map((h) => h.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('groups rows by day under headings', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    apiFetch.mockResolvedValue({
      items: [
        row('a', 'Hôm nay A'),
        row('b', 'Tuần này B', '2026-12-17T04:00:00.000Z'),
        row('c', 'Cũ C', '2026-11-01T04:00:00.000Z'),
      ],
      nextCursor: null,
    });
    setup();
    expect(await screen.findByText('Hôm nay A')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: messages.app.groupToday })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: messages.app.groupLast7 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: messages.app.groupOlder })).toBeInTheDocument();
  });

  it('shows a row once when two pages carry the same id, and adds no second history name', async () => {
    apiFetch
      .mockResolvedValueOnce({ items: [row('a', 'Một')], nextCursor: 'cur-1' })
      .mockResolvedValueOnce({
        items: [row('a', 'Một (bản cũ)'), row('b', 'Hai')],
        nextCursor: null,
      });
    setup();
    await screen.findByText('Một');
    // The sidebar nav already carries the "Lịch sử chat" name; the list must not repeat it.
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    intersect();
    await screen.findByText('Hai');
    expect(screen.getAllByRole('link', { name: /^Một/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Một' })).toBeInTheDocument();
  });

  it('marks the open conversation with aria-current and links rows to /c/<id>', async () => {
    pathname.value = '/c/b';
    apiFetch.mockResolvedValue({ items: [row('a', 'Một'), row('b', 'Hai')], nextCursor: null });
    setup();
    const open = await screen.findByRole('link', { name: 'Hai' });
    expect(open).toHaveAttribute('aria-current', 'page');
    expect(open).toHaveAttribute('href', '/c/b');
    expect(screen.getByRole('link', { name: 'Một' })).not.toHaveAttribute('aria-current');
  });

  it('requests the next page when the last row scrolls into view', async () => {
    apiFetch
      .mockResolvedValueOnce({ items: [row('a', 'Một')], nextCursor: 'cur-1' })
      .mockResolvedValueOnce({ items: [row('b', 'Hai')], nextCursor: null });
    setup();
    await screen.findByText('Một');
    expect(apiFetch).toHaveBeenCalledTimes(1);
    intersect();
    expect(await screen.findByText('Hai')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenLastCalledWith(expect.stringContaining('cursor=cur-1'));
  });

  it('calls onNavigate when a row is activated', async () => {
    apiFetch.mockResolvedValue({ items: [row('a', 'Một')], nextCursor: null });
    const onNavigate = vi.fn();
    const { user } = setup(onNavigate);
    await user.click(await screen.findByRole('link', { name: 'Một' }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
