import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchPage } from '@ai-chatbot/shared';
import messages from '@/locales/vi';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', () => ({ apiFetch }));

import { SearchDialog } from './index';

const m = messages.search;
const today = new Date().toISOString();
const conv = (i: number) => ({ id: `r${i}`, title: `Gần ${i}`, lastMessageAt: today });
const PROJECT = {
  kind: 'project' as const,
  id: 'p1',
  name: 'Học React: cấu hình',
  matches: [[11, 14]] as [number, number][],
  conversationCount: 4,
};
const TITLE = {
  kind: 'title' as const,
  id: 't1',
  title: 'Cấu hình ESLint cho React',
  lastMessageAt: today,
  project: null,
  matches: [[0, 3]] as [number, number][],
};
const MESSAGE = {
  kind: 'message' as const,
  id: 'c2',
  title: 'Dựng dự án Vite',
  lastMessageAt: today,
  project: null,
  messageId: 'msg-7',
  role: 'user' as const,
  snippet: '…chưa nhận file cấu hình…',
  matches: [[16, 19]] as [number, number][],
};
const REPLY = {
  ...MESSAGE,
  id: 'c3',
  title: 'Sửa lỗi CORS',
  messageId: 'msg-9',
  role: 'assistant' as const,
};

let recents: ReturnType<typeof conv>[];
let onSearch: (qs: URLSearchParams) => Promise<SearchPage>;
let observers: { cb: IntersectionObserverCallback; el: Element | null }[];
/** href of every link activated (jsdom does not navigate). */
let opened: string[];
const recordClick = (e: MouseEvent) => {
  const link = (e.target as Element).closest('a');
  if (link) opened.push(link.getAttribute('href')!);
};

const searchCalls = () =>
  apiFetch.mock.calls.map(([p]) => p as string).filter((p) => p.startsWith('/search'));
const queries = () => searchCalls().map((p) => new URLSearchParams(p.split('?')[1]).get('q'));

beforeEach(() => {
  recents = Array.from({ length: 12 }, (_, i) => conv(i));
  onSearch = () => Promise.resolve({ items: [TITLE, MESSAGE, REPLY], nextCursor: null });
  observers = [];
  opened = [];
  document.addEventListener('click', recordClick, true);
  apiFetch.mockReset();
  apiFetch.mockImplementation((path: string) =>
    path.startsWith('/search')
      ? onSearch(new URLSearchParams(path.split('?')[1]))
      : Promise.resolve({ items: recents, nextCursor: null }),
  );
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
      disconnect() {
        this.entry.el = null;
      }
    },
  );
});

afterEach(() => {
  document.removeEventListener('click', recordClick, true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Host({ onNavigate }: { onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={row} onClick={() => setOpen(true)}>
        mở
      </button>
      <SearchDialog
        open={open}
        onOpenChange={setOpen}
        onNavigate={onNavigate}
        returnFocusRef={row}
      />
    </>
  );
}

async function setup(onNavigate?: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={client}>
        <Host onNavigate={onNavigate} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  const user = userEvent.setup({ delay: null });
  await user.click(screen.getByRole('button', { name: 'mở' }));
  return { user, input: screen.getByRole('combobox', { name: m.label }) };
}

const active = (input: HTMLElement) =>
  document.getElementById(input.getAttribute('aria-activedescendant') ?? '');

describe('SearchDialog', () => {
  it('opens focused on the input and lists 8 recent conversations', async () => {
    const { input } = await setup();
    expect(input).toHaveFocus();
    const group = await screen.findByRole('group', { name: m.recent });
    const rows = within(group).getAllByRole('option');
    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent('Gần 0');
    expect(rows[0]).toHaveAttribute('href', '/c/r0');
    expect(active(input)).toBe(rows[0]);
  });

  it('says so when there is no conversation yet', async () => {
    recents = [];
    await setup();
    expect(await screen.findByText(messages.app.emptyHistory)).toBeInTheDocument();
  });

  it('keeps the recents and sends nothing for spaces or one character', async () => {
    const { user, input } = await setup();
    await user.type(input, '    ');
    await user.type(input, 'a ');
    await act(() => new Promise((r) => setTimeout(r, 350)));
    expect(screen.getByRole('group', { name: m.recent })).toBeInTheDocument();
    expect(searchCalls()).toEqual([]);
  });

  it('sends one request 250ms after the last key', async () => {
    const { input } = await setup();
    vi.useFakeTimers();
    for (const value of ['ca', 'cau', 'cau ', 'cau hinh']) {
      fireEvent.change(input, { target: { value } });
      act(() => vi.advanceTimersByTime(249));
    }
    expect(searchCalls()).toEqual([]);
    act(() => vi.advanceTimersByTime(1));
    expect(queries()).toEqual(['cau hinh']);
  });

  it('groups results, marks the words and says who wrote a message', async () => {
    const { user, input } = await setup();
    await user.type(input, 'cau');
    const titles = await screen.findByRole('group', { name: m.titles });
    expect(within(titles).getByText('Cấu').tagName).toBe('MARK');
    expect(within(titles).getByRole('option')).toHaveAttribute('href', '/c/t1');
    const found = within(screen.getByRole('group', { name: m.messages })).getAllByRole('option');
    expect(found).toHaveLength(2);
    expect(found[0]).toHaveTextContent('Dựng dự án Vite');
    expect(found[0]).toHaveTextContent('Bạn: …chưa nhận file cấu hình…');
    expect(found[0]).toHaveAttribute('href', '/c/c2?m=msg-7');
    expect(found[1]).toHaveTextContent('AI: …chưa nhận file cấu hình…');
    expect(screen.queryByRole('group', { name: m.recent })).not.toBeInTheDocument();
  });

  it('shows projects first, with their conversation count, and opens the project', async () => {
    onSearch = () => Promise.resolve({ items: [PROJECT, TITLE], nextCursor: null });
    const { user, input } = await setup();
    await user.type(input, 'cau');
    const group = await screen.findByRole('group', { name: m.projects });
    const row = within(group).getByRole('option');
    expect(row).toHaveTextContent('Học React: cấu hình4 cuộc chat');
    expect(within(row).getByText('cấu').tagName).toBe('MARK');
    expect(row).toHaveAttribute('href', '/projects/p1');
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby'))).toEqual([
      expect.stringContaining('project'),
      expect.stringContaining('title'),
    ]);
    await user.keyboard('{Enter}');
    expect(opened).toEqual(['/projects/p1']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'mở' })).toHaveFocus());
  });

  it('names the project of a conversation beside its title', async () => {
    const project = { id: 'p1', name: 'Luận văn' };
    onSearch = () =>
      Promise.resolve({
        items: [
          { ...TITLE, project },
          { ...MESSAGE, project },
          { ...MESSAGE, id: 'c9' },
        ],
        nextCursor: null,
      });
    const { user, input } = await setup();
    await user.type(input, 'cau');
    const rows = await screen.findAllByRole('option');
    expect(rows.slice(0, 2).map((r) => within(r).queryByText('Luận văn'))).not.toContain(null);
    expect(rows[0]).toHaveAccessibleName(/ trong project Luận văn/);
    expect(rows[1]).toHaveAccessibleName(/ trong project Luận văn/);
    expect(rows[2]).not.toHaveAccessibleName(/project/);
  });

  it('never shows a late answer to an earlier query', async () => {
    const answers = new Map<string, (page: SearchPage) => void>();
    onSearch = (qs) => new Promise((resolve) => answers.set(qs.get('q')!, resolve));
    const { user, input } = await setup();
    await user.type(input, 'cau');
    await waitFor(() => expect(answers.has('cau')).toBe(true));
    await user.type(input, ' hinh');
    // The old query is dropped at once, before the new one is even sent.
    expect(screen.getByRole('status', { name: m.loading })).toBeInTheDocument();
    await waitFor(() => expect(answers.has('cau hinh')).toBe(true));
    await act(async () => answers.get('cau hinh')!({ items: [TITLE], nextCursor: null }));
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    await act(async () => answers.get('cau')!({ items: [MESSAGE, REPLY], nextCursor: null }));
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.queryByText('Dựng dự án Vite')).not.toBeInTheDocument();
  });

  it('asks the server again when the same words are searched later', async () => {
    const { user, input } = await setup();
    await user.type(input, 'cau');
    await screen.findByRole('group', { name: m.titles });
    await user.clear(input);
    await screen.findByRole('group', { name: m.recent });
    onSearch = () => Promise.resolve({ items: [], nextCursor: null });
    await act(() => new Promise((r) => setTimeout(r, 300)));
    await user.type(input, 'cau');
    expect(await screen.findByText('Không tìm thấy cuộc chat nào có “cau”')).toBeInTheDocument();
    expect(screen.queryByText(REPLY.title)).not.toBeInTheDocument();
  });

  it('moves with the arrows, stops at the ends and opens with Enter', async () => {
    const onNavigate = vi.fn();
    const { user, input } = await setup(onNavigate);
    await user.type(input, 'cau');
    await screen.findByRole('group', { name: m.titles });
    const rows = screen.getAllByRole('option');
    expect(active(input)).toBe(rows[0]);
    await user.keyboard('{ArrowUp}');
    expect(active(input)).toBe(rows[0]);
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(active(input)).toBe(rows[2]);
    expect(rows[2]).toHaveAttribute('aria-selected', 'true');
    expect(rows[0]).toHaveAttribute('aria-selected', 'false');
    await user.keyboard('{ArrowUp}{Enter}');
    expect(opened).toEqual(['/c/c2?m=msg-7']);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('ignores the Enter that confirms an IME candidate', async () => {
    const { input } = await setup();
    await screen.findByRole('group', { name: m.recent });
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      const e = createEvent.keyDown(input, { key: 'Enter', ...init });
      fireEvent(input, e);
    }
    expect(opened).toEqual([]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('opens a title with a click', async () => {
    const { user, input } = await setup();
    await user.type(input, 'cau');
    await user.click(await screen.findByRole('option', { name: /ESLint/ }));
    expect(opened).toEqual(['/c/t1']);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('leaves focus to the opened message, not to the row', async () => {
    const { user, input } = await setup();
    await user.type(input, 'cau');
    await user.click(await screen.findByRole('option', { name: /Vite/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByRole('button', { name: 'mở' })).not.toHaveFocus();
  });

  it('Esc closes it, returns focus to the row and forgets the query', async () => {
    const { user, input } = await setup();
    await user.type(input, 'cau');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const row = screen.getByRole('button', { name: 'mở' });
    await waitFor(() => expect(row).toHaveFocus());
    await user.click(row);
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('shows the failure and retries', async () => {
    onSearch = () => Promise.reject(new Error('boom'));
    const { user, input } = await setup();
    await user.type(input, 'cau');
    expect(await screen.findByRole('alert')).toHaveTextContent(m.failed);
    onSearch = () => Promise.resolve({ items: [TITLE], nextCursor: null });
    await user.click(screen.getByRole('button', { name: m.retry }));
    expect(await screen.findByRole('option', { name: /ESLint/ })).toBeInTheDocument();
  });

  it('loads the next page at the end of the list, once per conversation', async () => {
    onSearch = (qs) =>
      Promise.resolve(
        qs.get('cursor') === 'next'
          ? { items: [MESSAGE, REPLY], nextCursor: null }
          : { items: [TITLE, MESSAGE], nextCursor: 'next' },
      );
    const { user, input } = await setup();
    await user.type(input, 'cau');
    await screen.findByRole('group', { name: m.titles });
    act(() => {
      observers
        .filter((o) => o.el)
        .forEach((o) => o.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as never));
    });
    expect(await screen.findByRole('option', { name: /CORS/ })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });
});
