import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { cookieGet } = vi.hoisted(() => ({ cookieGet: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: cookieGet }) }));

import { API_URL } from '@/libs/api';
import { getConversation } from './server';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  cookieGet.mockReset();
  cookieGet.mockReturnValue({ value: 'tok' });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const ID = '11111111-1111-4111-8111-111111111111';

describe('getConversation', () => {
  it('forwards the access cookie and returns the conversation with its messages', async () => {
    const payload = {
      conversation: { id: ID, title: 'T', lastMessageAt: '2026-12-21T00:00:00.000Z' },
      messages: [{ id: 'a', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
      olderCursor: 'c1',
      project: { id: 'p1', name: 'Luận văn' },
      pluginsOff: ['i1'],
    };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));

    const result = await getConversation(ID);

    expect(result).toEqual({ status: 'ok', ...payload });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_URL}/conversations/${ID}`);
    expect((init.headers as Record<string, string>).Cookie).toContain('tok');
    expect(init.cache).toBe('no-store');
  });

  it('is "gone" on a 404', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"NOT_FOUND"}', { status: 404 }));
    expect(await getConversation(ID)).toEqual({ status: 'gone' });
  });

  it('is "unauthenticated" on a 401, never "gone" (R3)', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"UNAUTHENTICATED"}', { status: 401 }));
    expect(await getConversation(ID)).toEqual({ status: 'unauthenticated' });
  });

  it('is "unauthenticated" without a cookie, without calling the API', async () => {
    cookieGet.mockReturnValue(undefined);
    expect(await getConversation(ID)).toEqual({ status: 'unauthenticated' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws on a server error so the failure is not shown as a missing chat', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(getConversation(ID)).rejects.toThrow();
  });
});
