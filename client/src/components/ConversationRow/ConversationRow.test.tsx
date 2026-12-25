import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Link from 'next/link';
import { NextIntlClientProvider } from 'next-intl';
import type { ConversationPage } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { ApiError } from '@/libs/api';
import { conversationsKey } from '@/constants/queryKeys';
import { useConversationTitle } from '@/hooks/useConversationTitle';

const { apiFetch, toast, replace, pathname } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { error: vi.fn() },
  replace: vi.fn(),
  pathname: { value: '/' },
}));

vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname.value,
}));
vi.mock('sonner', () => ({ toast }));

import { ConversationRow } from './index';

let n = 0;
let A = { id: 'a', title: 'Tên cũ', lastMessageAt: '2026-12-21T04:00:00.000Z' };

let qc: QueryClient;

const titleInCache = () =>
  qc.getQueryData<InfiniteData<ConversationPage>>(conversationsKey)?.pages[0]?.items[0]?.title;

function setup() {
  // The top-bar title store is module state: a fresh id per test keeps tests apart.
  A = { ...A, id: `a${n++}` };
  qc = new QueryClient();
  qc.setQueryData<InfiniteData<ConversationPage, string | null>>(conversationsKey, {
    pages: [{ items: [A], nextCursor: null }],
    pageParams: [null],
  });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        <nav>
          <Link href="/" data-new-chat="">
            Mới
          </Link>
          <ul>
            <ConversationRow item={A} active={false} />
          </ul>
        </nav>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup({ delay: null });
}

async function startRename(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole('button', { name: 'Tuỳ chọn cuộc chat' }));
  await u.click(await screen.findByRole('menuitem', { name: 'Đổi tên' }));
  return (await screen.findByRole('textbox', { name: 'Tên cuộc chat' })) as HTMLInputElement;
}

beforeEach(() => {
  apiFetch.mockReset();
  toast.error.mockReset();
  replace.mockReset();
  pathname.value = '/';
});

describe('ConversationRow rename', () => {
  it('Enter patches the normalized title and updates cache and top-bar title before the answer', async () => {
    let resolve!: (v: unknown) => void;
    apiFetch.mockReturnValue(new Promise((r) => (resolve = r)));
    const u = setup();
    const top = renderHook(() => useConversationTitle(A.id, 'Tên cũ'));
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, '  Tên   mới {Enter}');
    expect(apiFetch).toHaveBeenCalledWith(`/conversations/${A.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: 'Tên mới' }),
    });
    expect(titleInCache()).toBe('Tên mới');
    expect(top.result.current[0]).toBe('Tên mới');
    await act(async () => resolve({ conversation: { ...A, title: 'Tên mới' } }));
    expect(titleInCache()).toBe('Tên mới');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('Escape sends nothing and keeps the title', async () => {
    const u = setup();
    const input = await startRename(u);
    await u.type(input, 'xyz{Escape}');
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Tên cũ' })).toBeInTheDocument();
  });

  it('blur saves', async () => {
    apiFetch.mockResolvedValue({ conversation: { ...A, title: 'Khác' } });
    const u = setup();
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Khác');
    await u.tab();
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    expect(titleInCache()).toBe('Khác');
  });

  it('whitespace only cancels without a request', async () => {
    const u = setup();
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, '   {Enter}');
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Tên cũ' })).toBeInTheDocument();
  });

  it('a server TITLE_TOO_LONG restores the old title everywhere and toasts the vi.json message', async () => {
    apiFetch.mockRejectedValue(
      new ApiError(400, { code: 'VALIDATION_FAILED', fields: { title: 'TITLE_TOO_LONG' } }),
    );
    const u = setup();
    const top = renderHook(() => useConversationTitle(A.id, 'Tên cũ'));
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Quá dài{Enter}');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(messages.errors.TITLE_TOO_LONG));
    expect(titleInCache()).toBe('Tên cũ');
    expect(top.result.current[0]).toBe('Tên cũ');
    expect(screen.getByRole('link', { name: 'Tên cũ' })).toBeInTheDocument();
  });

  it('a title over 100 characters never reaches the server (toast, old title kept)', async () => {
    const u = setup();
    const input = await startRename(u);
    fireEvent.change(input, { target: { value: 'x'.repeat(101) } });
    await u.keyboard('{Enter}');
    expect(apiFetch).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(messages.errors.TITLE_TOO_LONG);
    expect(titleInCache()).toBe('Tên cũ');
  });

  it('60 graphemes that are 120 code points are over the server limit too', async () => {
    const u = setup();
    const input = await startRename(u);
    fireEvent.change(input, { target: { value: 'e\u0301'.repeat(60) } });
    await u.keyboard('{Enter}');
    expect(apiFetch).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(messages.errors.TITLE_TOO_LONG);
  });

  it('a network failure restores the title and toasts', async () => {
    apiFetch.mockRejectedValue(new ApiError(0, null));
    const u = setup();
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Mới{Enter}');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(titleInCache()).toBe('Tên cũ');
  });

  it('keeps the new title when a list refetch already in flight lands with the old one', async () => {
    let finishRefetch!: () => void;
    apiFetch.mockResolvedValue({ conversation: { ...A, title: 'Tên mới' } });
    const u = setup();
    // A refetch started before the rename, answering with the old title after it.
    const refetch = qc
      .fetchInfiniteQuery({
        queryKey: conversationsKey,
        initialPageParam: null as string | null,
        queryFn: () =>
          new Promise<ConversationPage>((r) => {
            finishRefetch = () => r({ items: [A], nextCursor: null });
          }),
        getNextPageParam: () => undefined,
        staleTime: 0,
      })
      .catch(() => undefined);
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Tên mới{Enter}');
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    finishRefetch?.();
    await refetch;
    await waitFor(() => expect(titleInCache()).toBe('Tên mới'));
  });

  it('a stale failure does not overwrite a newer rename', async () => {
    let failFirst!: () => void;
    apiFetch
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          failFirst = () => reject(new ApiError(500, { code: 'INTERNAL' }));
        }),
      )
      .mockResolvedValueOnce({ conversation: { ...A, title: 'Hai' } });
    const u = setup();
    let input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Một{Enter}');
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Hai{Enter}');
    await waitFor(() => expect(titleInCache()).toBe('Hai'));
    await act(async () => failFirst());
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(titleInCache()).toBe('Hai');
  });

  it('a 404 on the open conversation goes to /, and the row leaves the list', async () => {
    pathname.value = `/c/a${n}`; // the id setup() is about to give the row
    apiFetch.mockRejectedValue(new ApiError(404, { code: 'NOT_FOUND' }));
    const u = setup();
    const input = await startRename(u);
    await u.clear(input);
    await u.type(input, 'Mới{Enter}');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(
      qc.getQueryData<InfiniteData<ConversationPage>>(conversationsKey)?.pages[0]?.items,
    ).toEqual([]);
  });
});

describe('ConversationRow delete', () => {
  it('Cancel returns focus to the ⋯ button and leaves body clickable', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: 'Tuỳ chọn cuộc chat' }));
    await u.click(await screen.findByRole('menuitem', { name: 'Xoá cuộc chat' }));
    await screen.findByRole('alertdialog');
    expect(screen.getByRole('button', { name: 'Huỷ' })).toHaveFocus();
    await u.click(screen.getByRole('button', { name: 'Huỷ' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Tuỳ chọn cuộc chat' })).toHaveFocus(),
    );
    expect(document.body.style.pointerEvents).not.toBe('none');
  });

  it('after a delete, focus moves to "Cuộc chat mới"', async () => {
    apiFetch.mockResolvedValue(undefined);
    const u = setup();
    await u.click(screen.getByRole('button', { name: 'Tuỳ chọn cuộc chat' }));
    await u.click(await screen.findByRole('menuitem', { name: 'Xoá cuộc chat' }));
    await u.click(await screen.findByRole('button', { name: 'Xoá cuộc chat' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('link', { name: 'Mới' })).toHaveFocus());
    expect(document.body.style.pointerEvents).not.toBe('none');
  });

  it('the menu item opens the confirmation dialog with the title', async () => {
    const u = setup();
    await u.click(screen.getByRole('button', { name: 'Tuỳ chọn cuộc chat' }));
    await u.click(await screen.findByRole('menuitem', { name: 'Xoá cuộc chat' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('“Tên cũ”');
  });
});
