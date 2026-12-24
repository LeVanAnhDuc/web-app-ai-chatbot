import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));

import { leftOf, useUsageToday } from './usage';

describe('leftOf', () => {
  const of = (used: number, limit: number | null) =>
    leftOf({
      modelId: 'g',
      label: 'G',
      provider: 'gemini',
      turns: 0,
      used,
      limit,
    });

  it('is what remains, never below 0, and null without a limit', () => {
    expect(of(31, 50)).toBe(19);
    expect(of(60, 50)).toBe(0);
    expect(of(60, null)).toBeNull();
  });
});

describe('useUsageToday', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T23:59:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  function setup() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useUsageToday(), { wrapper });
  }
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('fetches again once the reset time has passed', async () => {
    apiFetch.mockReset();
    apiFetch
      .mockResolvedValueOnce({
        resetsAt: '2026-12-25T00:00:00.000Z',
        models: [],
      })
      .mockResolvedValue({ resetsAt: '2026-12-26T00:00:00.000Z', models: [] });
    const { result } = setup();
    await pass(50_000);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith('/usage/today');
    await pass(15_000);
    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(result.current.data?.resetsAt).toBe('2026-12-26T00:00:00.000Z');
    await pass(3_600_000);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('does not spin on a reset time too far off for a timer', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({
      resetsAt: '2099-01-01T00:00:00.000Z',
      models: [],
    });
    setup();
    await pass(1_000);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('asks again every minute while the server has not reset yet', async () => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({
      resetsAt: '2026-12-24T23:58:00.000Z',
      models: [],
    });
    setup();
    await pass(1_000);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    await pass(60_000);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});
