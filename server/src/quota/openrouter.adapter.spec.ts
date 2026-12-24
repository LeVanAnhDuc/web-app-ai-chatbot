import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenRouterQuotaAdapter } from './openrouter.adapter.js';

const KEY = 'sk-or-secret';
const NOW = new Date('2026-12-24T07:02:00Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

/** The part of the real answer that is read, plus fields that must not leak. */
const body = (free: unknown = { used: 23, limit: 50, remaining: 27 }) => ({
  data: {
    label: 'private-label',
    usage: 1.5,
    limit: null,
    free_model_daily_requests: free,
  },
});
const ok = (json: unknown = body()) => Response.json(json);

function setup(...answers: (() => Response | Promise<Response>)[]) {
  const fetchFn = vi.fn<typeof fetch>();
  for (const answer of answers) {
    fetchFn.mockImplementationOnce(async () => answer());
  }
  return { fetchFn, adapter: new OpenRouterQuotaAdapter(KEY, fetchFn) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OpenRouterQuotaAdapter', () => {
  it('maps the free requests of the key to one metric', async () => {
    const { adapter, fetchFn } = setup(() => ok());

    expect(await adapter.read(NOW)).toEqual([
      {
        kind: 'requests',
        window: 'day',
        used: 23,
        limit: 50,
        source: 'provider',
        observedAt: '2026-12-24T07:02:00.000Z',
        resetsAt: '2026-12-25T00:00:00.000Z',
        editable: false,
      },
    ]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/key');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      `Bearer ${KEY}`,
    );
  });

  it('takes a null limit as no limit', async () => {
    const { adapter } = setup(() =>
      ok(body({ used: 23, limit: null, remaining: null })),
    );

    const [metric] = await adapter.read(NOW);

    expect(metric).toMatchObject({ used: 23, limit: null });
  });

  it.each<[string, () => Response, string]>([
    [
      'a refused key',
      () => new Response(`bad ${KEY}`, { status: 401 }),
      'HTTP_401',
    ],
    ['a body that is not JSON', () => new Response(KEY), 'BAD_RESPONSE'],
    ['a null body', () => ok(null), 'BAD_RESPONSE'],
    ['no quota field', () => ok({ data: { label: KEY } }), 'BAD_RESPONSE'],
    [
      'a quota that is not a number',
      () => ok(body({ used: KEY, limit: 50 })),
      'BAD_RESPONSE',
    ],
    ['a quota without limit', () => ok(body({ used: 1 })), 'BAD_RESPONSE'],
    [
      'a network failure',
      () => {
        throw new TypeError(`fetch failed ${KEY}`);
      },
      'NETWORK',
    ],
  ])('throws only a code for %s', async (_name, answer, code) => {
    const { adapter } = setup(answer);

    const err: unknown = await adapter.read(NOW).catch((e: unknown) => e);

    expect(err).toMatchObject({ code });
    expect((err as Error).message).toBe(`could not read quota (${code})`);
    expect((err as Error).cause).toBeUndefined();
  });

  it('gives up after 5 seconds, also while the body is still coming', async () => {
    const timeout = new AbortController();
    const spy = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeout.signal);
    const fetchFn = vi.fn<typeof fetch>(
      async (_url, init) =>
        new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener('abort', () =>
                controller.error(init.signal?.reason),
              );
            },
          }),
        ),
    );
    const reading = new OpenRouterQuotaAdapter(KEY, fetchFn).read(NOW);
    timeout.abort(new DOMException('late', 'TimeoutError'));

    await expect(reading).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(spy).toHaveBeenCalledWith(5_000);
  });

  it('keeps an answer for 30 seconds, with the time it was read', async () => {
    const { adapter, fetchFn } = setup(
      () => ok(),
      () => ok(body({ used: 24, limit: 50 })),
    );

    const first = await adapter.read(NOW);
    expect(await adapter.read(later(29_999))).toEqual(first);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const [metric] = await adapter.read(later(30_000));
    expect(metric).toMatchObject({
      used: 24,
      observedAt: later(30_000).toISOString(),
    });
  });

  it('makes one request for two reads at the same time', async () => {
    const { adapter, fetchFn } = setup(() => ok());

    await Promise.all([adapter.read(NOW), adapter.read(NOW)]);

    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does not keep an answer past the reset', async () => {
    const { adapter } = setup(
      () => ok(),
      () => ok(body({ used: 0, limit: 50 })),
    );
    await adapter.read(new Date('2026-12-24T23:59:55Z'));

    const [metric] = await adapter.read(new Date('2026-12-25T00:00:00Z'));

    expect(metric.used).toBe(0);
  });

  it('tries again right after a failure', async () => {
    const { adapter, fetchFn } = setup(
      () => new Response(null, { status: 500 }),
      () => ok(),
    );
    await expect(adapter.read(NOW)).rejects.toThrow();

    expect(await adapter.read(NOW)).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('fails both of two reads at the same time, then tries again', async () => {
    const { adapter, fetchFn } = setup(
      () => new Response(null, { status: 500 }),
      () => ok(),
    );

    const both = await Promise.allSettled([
      adapter.read(NOW),
      adapter.read(NOW),
    ]);

    const failed = { status: 'rejected', reason: { code: 'HTTP_500' } };
    expect(both).toMatchObject([failed, failed]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await adapter.read(NOW)).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
