import { createGuardedFetch } from 'guarded-fetch';

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The only way the server calls an app (docs/specs/plugins/design.md §5,
 * "Gọi ra ngoài"): https, no internal address, no redirect, 2 MB. There is no
 * timeout, the caller passes a signal.
 *
 * `allowLoopback` is for the fake servers of the tests and lets plain http on
 * this machine skip the address checks. `redirect: 'manual'` gives a redirect back as
 * the answer it is, for a caller who only wants to know whether somebody answers.
 */
export function createOutboundFetch(opts: {
  allowLoopback: boolean;
  redirect?: 'error' | 'manual';
}): typeof fetch {
  const { redirect = 'error' } = opts;
  const guarded = createGuardedFetch({ blockedEncodings: ['br'] });

  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const loopback =
      opts.allowLoopback &&
      url.protocol === 'http:' &&
      LOOPBACK_HOSTS.has(url.hostname);
    if (!loopback && url.protocol !== 'https:') {
      throw new TypeError('outbound requests need https');
    }
    const send = loopback ? fetch : guarded;
    return limitBody(await send(input, { ...init, redirect }));
  };
}

function limitBody(response: Response): Response {
  if (!response.body) return response;

  let size = 0;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          controller.error(new Error('response is larger than 2 MB'));
        } else {
          controller.enqueue(chunk);
        }
      },
    }),
  );
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers],
  });
}
