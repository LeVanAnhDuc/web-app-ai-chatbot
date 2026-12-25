import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, refreshOnce } from './api';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const fetchMock = vi.fn<typeof fetch>();
const assign = vi.fn();

function urlOf(call: unknown[]): string {
  return String(call[0]);
}

function callsTo(suffix: string) {
  return fetchMock.mock.calls.filter((c) => urlOf(c).endsWith(suffix));
}

beforeEach(() => {
  fetchMock.mockReset();
  assign.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('location', { assign, pathname: '/c/9', search: '?a=1' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('returns parsed JSON and always sends credentials: include', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { user: { id: '1', email: 'a@b.co' } }));
    const res = await apiFetch<{ user: { id: string } }>('/auth/me');
    expect(res.user.id).toBe('1');
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include');
    expect(urlOf(fetchMock.mock.calls[0])).toMatch(/\/auth\/me$/);
  });

  it('sends Content-Type: application/json when there is a body', async () => {
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ a: 1 }) });
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('on 401 refreshes once and retries the request', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' }))
      .mockResolvedValueOnce(json(200, {}))
      .mockResolvedValueOnce(json(200, { user: { id: '1' } }));
    const res = await apiFetch<{ user: { id: string } }>('/auth/me');
    expect(res.user.id).toBe('1');
    expect(callsTo('/auth/refresh')).toHaveLength(1);
    expect(callsTo('/auth/me')).toHaveLength(2);
    for (const call of fetchMock.mock.calls) expect(call[1]?.credentials).toBe('include');
  });

  it('three parallel 401s trigger exactly one refresh and all retry', async () => {
    let refreshes = 0;
    const seen: Record<string, number> = {};
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshes += 1;
        await new Promise((r) => setTimeout(r, 10));
        return json(200, {});
      }
      seen[url] = (seen[url] ?? 0) + 1;
      return seen[url] === 1 ? json(401, { code: 'UNAUTHENTICATED' }) : json(200, { ok: url });
    });
    const out = await Promise.all([apiFetch('/a'), apiFetch('/b'), apiFetch('/c')]);
    expect(refreshes).toBe(1);
    expect(out).toHaveLength(3);
    expect(callsTo('/a')).toHaveLength(2);
    expect(callsTo('/b')).toHaveLength(2);
    expect(callsTo('/c')).toHaveLength(2);
  });

  it('redirects to login once and rejects with ApiError 401 when refresh fails', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, { code: 'UNAUTHENTICATED' }))
      .mockResolvedValueOnce(json(401, { code: 'AUTH_REFRESH_INVALID' }));
    const err = await apiFetch('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(`/login?next=${encodeURIComponent('/c/9?a=1')}`);
  });

  it('does not refresh on 401 from /auth/login', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { code: 'AUTH_INVALID_CREDENTIALS' }));
    const err = await apiFetch('/auth/login', { method: 'POST', body: '{}' }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect((err as ApiError).body).toEqual({ code: 'AUTH_INVALID_CREDENTIALS' });
    expect(callsTo('/auth/refresh')).toHaveLength(0);
    expect(assign).not.toHaveBeenCalled();
  });

  it('rejects with ApiError status 0 and null body on a network failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const err = await apiFetch('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(0);
    expect((err as ApiError).body).toBeNull();
  });

  it('rejects with a null body when the error response is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    const err = await apiFetch('/auth/me').catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).body).toBeNull();
  });
});

describe('refreshOnce', () => {
  it('returns false on a network failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await refreshOnce()).toBe(false);
  });
});

describe('redirectToLogin', () => {
  async function fresh() {
    vi.resetModules();
    return import('./api');
  }

  it('does nothing when already on /login or /register (no /login?next=/login loop)', async () => {
    const { redirectToLogin } = await fresh();
    for (const pathname of ['/login', '/register']) {
      vi.stubGlobal('location', { assign, pathname, search: '' });
      redirectToLogin();
    }
    expect(assign).not.toHaveBeenCalled();
  });

  it('redirects only once when several parallel callers fail their shared refresh', async () => {
    const { apiFetch } = await fresh();
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith('/auth/refresh')
        ? json(401, { code: 'AUTH_REFRESH_INVALID' })
        : json(401, { code: 'UNAUTHENTICATED' }),
    );
    await Promise.allSettled([apiFetch('/a'), apiFetch('/b'), apiFetch('/c')]);
    expect(assign).toHaveBeenCalledTimes(1);
  });
});
