import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { ConversationPage } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { ApiError } from '@/libs/api';

const { apiFetch, toast, replace, path } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  toast: { error: vi.fn() },
  replace: vi.fn(),
  path: { value: '/' },
}));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => path.value,
}));
vi.mock('sonner', () => ({ toast }));

import { useDeleteConversation, useRenameConversation } from './useConversationActions';
import { useMarkOpenProject } from './useOpenProject';
import { conversationsKey } from '@/constants/queryKeys';
import { markSigningOut } from '@/libs/signingOut';

let n = 0;
let qc: QueryClient;
let invalidate: ReturnType<typeof vi.spyOn>;

function setup() {
  const item = { id: `act${n++}`, title: 'Cũ', lastMessageAt: '2026-12-21T04:00:00.000Z' };
  qc = new QueryClient();
  qc.setQueryData<InfiniteData<ConversationPage, string | null>>(conversationsKey, {
    pages: [{ items: [item], nextCursor: null }],
    pageParams: [null],
  });
  invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="vi" messages={messages}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  return { item, wrapper };
}

beforeEach(() => {
  apiFetch.mockReset();
  toast.error.mockReset();
  replace.mockReset();
  path.value = '/';
});

describe('conversation actions refresh the list once settled', () => {
  it('rename success invalidates after the PATCH, so server truth lands', async () => {
    const { item, wrapper } = setup();
    apiFetch.mockResolvedValue({ conversation: { ...item, title: 'Mới' } });
    const { result } = renderHook(() => useRenameConversation(item), { wrapper });
    await result.current('Mới');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: conversationsKey });
    expect(invalidate.mock.invocationCallOrder[0]).toBeGreaterThan(
      apiFetch.mock.invocationCallOrder[0],
    );
  });

  it('rename failure invalidates too (a cancelled refetch is retried)', async () => {
    const { item, wrapper } = setup();
    apiFetch.mockRejectedValue(new ApiError(500, null));
    const { result } = renderHook(() => useRenameConversation(item), { wrapper });
    await result.current('Mới');
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('delete success and failure both invalidate', async () => {
    const { item, wrapper } = setup();
    apiFetch.mockResolvedValue(undefined);
    const { result } = renderHook(() => useDeleteConversation(), { wrapper });
    await result.current(item);
    expect(invalidate).toHaveBeenCalledTimes(1);

    apiFetch.mockRejectedValue(new ApiError(500, null));
    await result.current(item);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('does not invalidate once signing out', async () => {
    const { item, wrapper } = setup();
    markSigningOut(qc);
    apiFetch.mockResolvedValue({ conversation: { ...item, title: 'Mới' } });
    const rename = renderHook(() => useRenameConversation(item), { wrapper });
    await rename.result.current('Mới');
    const del = renderHook(() => useDeleteConversation(), { wrapper });
    await del.result.current(item);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe('deleting the open conversation', () => {
  it.each([
    [null, '/'],
    ['p1', '/projects/p1'],
  ])('in project %s goes to %s', async (projectId, target) => {
    const { item, wrapper } = setup();
    path.value = `/c/${item.id}`;
    apiFetch.mockResolvedValue(undefined);
    const { result } = renderHook(
      () => {
        useMarkOpenProject(projectId);
        return useDeleteConversation();
      },
      { wrapper },
    );
    await result.current(item);
    expect(replace).toHaveBeenCalledWith(target);
  });
});
