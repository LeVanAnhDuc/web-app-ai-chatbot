import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_URL } from '@/libs/api';
import type { ChatMessage } from '@/libs/chatTransport';
import { useOlderMessages } from './useOlderMessages';

const fetchMock = vi.fn();
const m = (id: string): ChatMessage => ({ id, role: 'user', parts: [{ type: 'text', text: id }] });
const page = (ids: string[], olderCursor: string | null) =>
  new Response(JSON.stringify({ messages: ids.map(m), olderCursor }), { status: 200 });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const setup = (cursor: string | null = 'c1') =>
  renderHook(() => useOlderMessages('conv', cursor)).result;
const ids = (r: ReturnType<typeof setup>) => r.current.older.map((x) => x.id);

describe('useOlderMessages', () => {
  it('prepends page after page in order and stops at the start', async () => {
    fetchMock
      .mockResolvedValueOnce(page(['c', 'd'], 'c2'))
      .mockResolvedValueOnce(page(['a', 'b'], null));
    const r = setup();
    act(() => r.current.loadMore());
    expect(r.current.status).toBe('loading');
    await waitFor(() => expect(r.current.status).toBe('idle'));
    act(() => r.current.loadMore());
    await waitFor(() => expect(ids(r)).toEqual(['a', 'b', 'c', 'd']));
    expect(r.current.hasMore).toBe(false);
    act(() => r.current.loadMore());
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      `${API_URL}/conversations/conv/messages?cursor=c1`,
      `${API_URL}/conversations/conv/messages?cursor=c2`,
    ]);
  });

  it('sends one request however often it is asked, and none without a cursor', async () => {
    fetchMock.mockImplementation(async () => page(['a'], null));
    const r = setup();
    act(() => {
      r.current.loadMore();
      r.current.loadMore();
    });
    await waitFor(() => expect(ids(r)).toEqual(['a']));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const none = setup(null);
    act(() => none.current.loadMore());
    expect(none.current.hasMore).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stays in error until retry is asked for', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{"code":"INTERNAL"}', { status: 500 }))
      .mockResolvedValueOnce(page(['a'], null));
    const r = setup();
    act(() => r.current.loadMore());
    await waitFor(() => expect(r.current.status).toBe('error'));
    act(() => r.current.loadMore());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => r.current.retry());
    await waitFor(() => expect(ids(r)).toEqual(['a']));
    expect(r.current.status).toBe('idle');
  });

  it('truncates from a message, and the undo puts it back behind pages loaded meanwhile', async () => {
    fetchMock
      .mockResolvedValueOnce(page(['c', 'd', 'e'], 'c2'))
      .mockResolvedValueOnce(page(['a', 'b'], null));
    const r = setup();
    act(() => r.current.loadMore());
    await waitFor(() => expect(ids(r)).toEqual(['c', 'd', 'e']));
    let undo = () => {};
    act(() => {
      undo = r.current.truncateFrom('d');
    });
    expect(ids(r)).toEqual(['c']);
    act(() => r.current.loadMore());
    await waitFor(() => expect(ids(r)).toEqual(['a', 'b', 'c']));
    act(() => undo());
    expect(ids(r)).toEqual(['a', 'b', 'c', 'd', 'e']);
    act(() => {
      r.current.truncateFrom('unknown');
    });
    expect(ids(r)).toHaveLength(5);
  });

  it('reset and showAround replace everything and drop a page still on its way', async () => {
    let answer: (res: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const r = setup();
    act(() => r.current.loadMore());
    act(() => r.current.showAround({ messages: [m('x'), m('y')], olderCursor: 'c9' }));
    await act(async () => answer(page(['stale'], null)));
    expect(ids(r)).toEqual(['x', 'y']);
    expect(r.current).toMatchObject({ hasMore: true, status: 'idle' });

    act(() => r.current.reset(null));
    expect(ids(r)).toEqual([]);
    expect(r.current.hasMore).toBe(false);
  });
});
