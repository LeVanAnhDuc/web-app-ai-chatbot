import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { markSigningOut } from '@/libs/signingOut';
import { leftOf, useUsageHistory, useUsageToday } from './useUsage';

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

  function setup(useHook: () => ReturnType<typeof useUsageToday> = useUsageToday) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { ...renderHook(useHook, { wrapper }), client };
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

  /** Answers today with each reset time in turn (the last one for good). */
  function serve(...resets: string[]) {
    apiFetch.mockReset();
    apiFetch.mockImplementation(async (path: string) =>
      path === '/usage/today'
        ? { resetsAt: resets.length > 1 ? resets.shift() : resets[0], models: [] }
        : { days: [], models: [] },
    );
  }
  const calls = (path: string) => apiFetch.mock.calls.filter(([p]) => p === path).length;
  const useBoth = () => {
    useUsageHistory();
    return useUsageToday();
  };

  it('fetches the history again when the day has reset', async () => {
    serve('2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z');
    setup(useBoth);
    await pass(50_000);
    expect(calls('/usage/history')).toBe(1);
    await pass(15_000);
    expect(calls('/usage/today')).toBe(2);
    expect(calls('/usage/history')).toBe(2);
  });

  it('leaves the history alone while the day is the same', async () => {
    serve('2026-12-24T23:58:00.000Z');
    setup(useBoth);
    await pass(61_000);
    expect(calls('/usage/today')).toBe(2);
    expect(calls('/usage/history')).toBe(1);
  });

  it.each(['focus', 'online'])(
    'catches up on %s after sleeping through the reset',
    async (event) => {
      serve('2026-12-25T00:00:00.000Z', '2026-12-26T00:00:00.000Z');
      setup(useBoth);
      await pass(1_000);
      await act(async () => void window.dispatchEvent(new Event(event)));
      await pass(10);
      expect(calls('/usage/today')).toBe(1);
      // Asleep: the clock jumps, no timer has fired yet.
      vi.setSystemTime(new Date('2026-12-25T06:00:00.000Z'));
      await act(async () => void window.dispatchEvent(new Event(event)));
      await pass(10);
      expect(calls('/usage/today')).toBe(2);
      expect(calls('/usage/history')).toBe(2);
    },
  );

  it.each(['focus', 'online'])('asks nothing on %s once the session has ended', async (event) => {
    serve('2026-12-25T00:00:00.000Z');
    const { client } = setup();
    await pass(1_000);
    // No re-render happens here, as between the logout and the unmount.
    markSigningOut(client);
    vi.setSystemTime(new Date('2026-12-25T06:00:00.000Z'));
    await act(async () => void window.dispatchEvent(new Event(event)));
    await pass(10);
    expect(calls('/usage/today')).toBe(1);
  });

  it('asks nothing when the reset timer fires after the session has ended', async () => {
    serve('2026-12-25T00:00:00.000Z');
    const { client } = setup();
    await pass(1_000);
    markSigningOut(client);
    await pass(3_600_000);
    expect(calls('/usage/today')).toBe(1);
  });

  it.each([
    ['tab return', ['visibilitychange']],
    ['reconnect', ['offline', 'online']],
  ])('asks for no history on %s once the session has ended', async (_, events) => {
    serve('2026-12-25T00:00:00.000Z');
    const { client } = setup(useBoth);
    // Older than the app's 30 s staleTime.
    await pass(31_000);
    markSigningOut(client);
    for (const event of events) {
      await act(async () => void window.dispatchEvent(new Event(event)));
    }
    await pass(10);
    expect(calls('/usage/history')).toBe(1);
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
