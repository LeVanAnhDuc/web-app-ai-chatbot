import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch, toast } = vi.hoisted(() => ({ apiFetch: vi.fn(), toast: { error: vi.fn() } }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('sonner', () => ({ toast }));

import { ApiError } from '@/libs/api';
import messages from '@/locales/vi';
import { installedOf } from '@/test/plugins';
import { useConversationPlugins } from './useConversationPlugins';

const A = installedOf({ id: 'a', name: 'A' });
const B = installedOf({ id: 'b', name: 'B' });
/** Every PUT as "app on|off"; `answer` decides how it ends. */
let puts: string[];
let answer: (put: string) => Promise<void>;
let installed: unknown[];

beforeEach(() => {
  puts = [];
  answer = async () => undefined;
  installed = [A, B];
  toast.error.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/plugins') return { plugins: installed };
    expect(init?.method).toBe('PUT');
    const { enabled } = JSON.parse(String(init?.body)) as { enabled: boolean };
    const put = `${url.replace('/conversations/c1/plugins/', '')} ${enabled ? 'on' : 'off'}`;
    puts.push(put);
    return answer(put);
  });
});

function setup(over: Partial<Parameters<typeof useConversationPlugins>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </NextIntlClientProvider>
  );
  const initialProps = {
    conversationId: 'c1',
    isNew: false,
    initialOff: [] as string[],
    menuOpen: false,
    ...over,
  };
  const { result, rerender, unmount } = renderHook((props) => useConversationPlugins(props), {
    wrapper,
    initialProps,
  });
  return {
    result,
    unmount,
    set: (id: string, off: boolean) => act(async () => result.current.setOff(id, off)),
    change: (props: Partial<typeof initialProps>) => rerender({ ...initialProps, ...props }),
    off: () => [...result.current.off].sort(),
  };
}
/** A request that ends when the test says so. */
function held() {
  let end!: { ok(): void; fail(err: unknown): void };
  const promise = new Promise<void>((ok, fail) => (end = { ok, fail }));
  return { promise, ...end };
}

describe('the list', () => {
  it('is loaded once the menu opens, without apps that cannot be used', async () => {
    installed = [
      A,
      installedOf({ id: 'x', enabled: false }),
      installedOf({ id: 'y', supported: false }),
      installedOf({ id: 'z', status: 'needs_auth' }),
    ];
    const { result, change } = setup();
    expect(apiFetch).not.toHaveBeenCalled();
    expect(result.current.plugins).toBeUndefined();
    change({ menuOpen: true });
    await waitFor(() => expect(result.current.plugins).toEqual([A]));
    expect(result.current.anyInstalled).toBe(true);
  });
});

describe('an existing conversation', () => {
  it('saves a switch at once', async () => {
    const { set, off } = setup({ initialOff: ['a'] });
    await set('b', true);
    expect(off()).toEqual(['a', 'b']);
    await set('a', false);
    expect(off()).toEqual(['b']);
    expect(puts).toEqual(['b off', 'a on']);
  });

  it('puts a switch back when it could not be saved, and says why', async () => {
    const { set, off, result } = setup();
    const put = held();
    answer = () => put.promise;
    await set('a', true);
    expect(off()).toEqual(['a']);
    const settled = result.current.settled();
    await act(async () => put.fail(new ApiError(0, null)));
    expect(off()).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith(messages.errors.NETWORK);
    // A message that waited for it is not sent.
    expect(await settled).toBe(false);
    expect(await result.current.settled()).toBe(true);
  });

  it('sends the changes of one app in order, and only the last one counts', async () => {
    const { set, off, result } = setup();
    const first = held();
    answer = (put) => (put === 'a off' ? first.promise : Promise.resolve());
    await set('a', true);
    await set('a', false);
    expect(puts).toEqual(['a off']);
    let settled: boolean | null = null;
    void result.current.settled().then((ok) => (settled = ok));
    await act(async () => first.fail(new ApiError(500, null)));
    await waitFor(() => expect(settled).toBe(true));
    expect(puts).toEqual(['a off', 'a on']);
    expect(off()).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('looks at the list again when the app is gone, and holds no message back', async () => {
    const { set, off, result, change } = setup();
    change({ menuOpen: true });
    await waitFor(() => expect(result.current.plugins).toHaveLength(2));
    installed = [B];
    const put = held();
    answer = () => put.promise;
    await set('a', true);
    const settled = result.current.settled();
    await act(async () => put.fail(new ApiError(404, { code: 'NOT_FOUND' })));
    expect(await settled).toBe(true);
    expect(off()).toEqual([]);
    await waitFor(() => expect(result.current.plugins).toEqual([B]));
  });

  it('takes over what the server has, except what is still on its way', async () => {
    const { set, off, result } = setup({ initialOff: ['b'] });
    const put = held();
    answer = () => put.promise;
    await set('a', true);
    act(() => result.current.sync(['c'], result.current.mark()));
    expect(off()).toEqual(['a', 'c']);
    await act(async () => put.ok());
    expect(off()).toEqual(['a', 'c']);
  });
});

describe('a read that began before a change', () => {
  it('does not undo a switch that was flipped and saved meanwhile', async () => {
    const { set, off, result } = setup({ initialOff: ['b'] });
    const mark = result.current.mark();
    await set('a', true);
    await set('b', false);
    expect(await result.current.settled()).toBe(true);
    act(() => result.current.sync(['b', 'c'], mark));
    expect(off()).toEqual(['a', 'c']);
    // One that began after them is newer than both.
    act(() => result.current.sync(['b'], result.current.mark()));
    expect(off()).toEqual(['b']);
  });

  it('does not undo one that was flipped before it but saved during it', async () => {
    const { set, off, result } = setup();
    const put = held();
    answer = () => put.promise;
    await set('a', true);
    const mark = result.current.mark();
    await act(async () => put.ok());
    act(() => result.current.sync([], mark));
    expect(off()).toEqual(['a']);
  });
});

describe('a new conversation', () => {
  it('keeps the switches for the first message and saves nothing itself', async () => {
    const { set, result, change } = setup({ isNew: true });
    await set('a', true);
    expect(result.current.offForNewChat()).toEqual(['a']);
    expect(await result.current.settled()).toBe(true);
    change({ isNew: false });
    await act(async () => undefined);
    expect(puts).toEqual([]);
    // From here on they are saved at once.
    await set('a', false);
    expect(puts).toEqual(['a on']);
  });

  it('saves what was switched while the first message was on its way', async () => {
    const { set, off, result, change } = setup({ isNew: true });
    await set('a', true);
    result.current.offForNewChat();
    await set('a', false);
    await set('b', true);
    expect(puts).toEqual([]);
    change({ isNew: false });
    await waitFor(() => expect(puts.sort()).toEqual(['a on', 'b off']));
    expect(off()).toEqual(['b']);
  });

  it('sends the present switches again after a failed first message', async () => {
    const { set, off, result } = setup({ isNew: true });
    await set('a', true);
    result.current.offForNewChat();
    await set('b', true);
    // That attempt may have created the conversation all the same.
    answer = async () => {
      throw new ApiError(404, { code: 'NOT_FOUND' });
    };
    expect(await result.current.settled()).toBe(true);
    expect(puts).toEqual(['b off']);
    expect(off()).toEqual(['a', 'b']);
    expect(toast.error).not.toHaveBeenCalled();
    expect(result.current.offForNewChat().sort()).toEqual(['a', 'b']);
  });

  it('saves them when the page is left before the first message was accepted', async () => {
    vi.useFakeTimers();
    try {
      const { set, result, unmount } = setup({ isNew: true });
      result.current.offForNewChat();
      await set('a', true);
      // The server is still creating the conversation.
      answer = async () => {
        if (puts.length === 1) throw new ApiError(404, { code: 'NOT_FOUND' });
      };
      unmount();
      await vi.advanceTimersByTimeAsync(0);
      expect(puts).toEqual(['a off']);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(puts).toEqual(['a off', 'a off']);
      expect(toast.error).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up when that conversation never comes to exist', async () => {
    vi.useFakeTimers();
    try {
      const { set, result, unmount } = setup({ isNew: true });
      result.current.offForNewChat();
      await set('a', true);
      answer = async () => {
        throw new ApiError(404, { code: 'NOT_FOUND' });
      };
      unmount();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(puts).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('also when the tab is closed, with a request that outlives it', async () => {
    const { set, result } = setup({ isNew: true });
    result.current.offForNewChat();
    await set('a', true);
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(puts).toEqual(['a off']));
    expect(apiFetch.mock.calls.at(-1)![1]).toMatchObject({ keepalive: true });
  });

  it('saves nothing on leaving when no message was sent, or nothing changed since', async () => {
    const unsent = setup({ isNew: true });
    await unsent.set('a', true);
    unsent.unmount();
    const same = setup({ isNew: true });
    await same.set('a', true);
    same.result.current.offForNewChat();
    same.unmount();
    await act(async () => undefined);
    expect(puts).toEqual([]);
  });
});
