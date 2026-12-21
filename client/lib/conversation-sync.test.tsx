import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { conversationsKey, markSigningOut, useConversationSync } from './conversations';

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
