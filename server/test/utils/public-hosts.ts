import type { createGuardedFetch } from 'guarded-fetch';

type Guarded = typeof import('guarded-fetch');

/**
 * Host -> origin of the server on this machine that answers for it. Any other
 * address takes the real way out, with every check.
 */
export const publicHosts = new Map<string, string>();

/**
 * Lets the fake servers of a test have public https addresses, as a user pastes
 * them. In the test file:
 *
 *   vi.mock('guarded-fetch', async (importActual) =>
 *     (await import('../utils/public-hosts.js')).withPublicHosts(await importActual()));
 */
export function withPublicHosts(actual: Guarded): Guarded {
  const create: typeof createGuardedFetch = (options) => {
    const guarded = actual.createGuardedFetch(options);
    const trusting = new Map<string, typeof guarded>();
    return (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input);
      const origin = publicHosts.get(url.host);
      if (!origin) return guarded(input, init);
      let send = trusting.get(origin);
      if (!send) {
        send = actual.createGuardedFetch({
          ...options,
          trustedOrigins: [origin],
        });
        trusting.set(origin, send);
      }
      return send(origin + url.pathname + url.search, init);
    }) as typeof guarded;
  };
  return { ...actual, createGuardedFetch: create };
}
