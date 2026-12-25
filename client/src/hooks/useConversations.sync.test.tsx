import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { useConversations, useConversationSync } from './useConversations';
import { conversationsKey } from '@/constants/queryKeys';
import { markSigningOut } from '@/libs/signingOut';

beforeEach(() => apiFetch.mockReset());

function setup() {
  const qc = new QueryClient();
  qc.setQueryData(conversationsKey, {
    pages: [{ items: [], nextCursor: null }],
    pageParams: [null],
  });
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useConversationSync(), { wrapper });
  return { qc, invalidate, sync: result.current };
}

describe('useConversations focus refetch', () => {
  function mount(qc: QueryClient) {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    return renderHook(() => useConversations(), { wrapper });
  }
  async function focus() {
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
  }

  it('refetches the list when the tab regains focus', async () => {
    apiFetch.mockResolvedValue({ items: [], nextCursor: null });
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 0, retry: 0 } } });
    mount(qc);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    await focus();
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });

  it('does not refetch on focus once signing out', async () => {
    apiFetch.mockResolvedValue({ items: [], nextCursor: null });
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 0, retry: 0 } } });
    mount(qc);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    markSigningOut(qc);
    await focus();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});

describe('useConversationSync', () => {
  it('reconciles and bumps normally', () => {
    const { sync, invalidate, qc } = setup();
    sync.onConversationActivity({ id: 'a', title: 'A' });
    sync.onStreamEnd();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(qc.getQueryData(conversationsKey))).toContain('"a"');
  });

  it('does nothing once the logout POST succeeded (a refetch would use a dead session)', () => {
    const { sync, invalidate, qc } = setup();
    markSigningOut(qc);
    sync.onConversationActivity({ id: 'a', title: 'A' });
    sync.onStreamEnd();
    expect(invalidate).not.toHaveBeenCalled();
    expect(JSON.stringify(qc.getQueryData(conversationsKey))).not.toContain('"a"');
  });

  it('a fresh client (the next login) is not affected', () => {
    markSigningOut(new QueryClient());
    const { sync, invalidate } = setup();
    sync.onStreamEnd();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
