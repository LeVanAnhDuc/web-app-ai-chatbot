import type { OAuthClientInformation } from '@ai-sdk/mcp';
import { assertOrigin } from './oauth-provider.js';
import type { PinnedPlaces } from './oauth-provider.js';

const isUrl = (value: unknown): value is string =>
  typeof value === 'string' && URL.canParse(value);
const includes = (list: unknown, value: string) =>
  Array.isArray(list) && list.includes(value);

/**
 * What a custom app and its auth server say about the login, read from the answers the
 * MCP library gets: the library keeps it to itself.
 */
export class LoginDiscovery {
  /** The auth server the app names; undefined while it names none. */
  private named?: string;
  /** Null when the auth server answered, but not with metadata. */
  private metadata?: Record<string, unknown> | null;
  private serverOrigin?: string;
  /** Some request got no answer, or one that says to come back later. */
  private lost = false;
  private registrationRefused = false;

  watch(send: typeof fetch): typeof fetch {
    return async (input, init) => {
      try {
        const response = await send(input, init);
        const url = new URL(input instanceof Request ? input.url : input);
        await this.note(url, init?.method, response);
        return response;
      } catch (error) {
        this.lost = true;
        throw error;
      }
    };
  }

  private async note(
    { pathname, origin }: URL,
    method: string | undefined,
    response: Response,
  ): Promise<void> {
    if (response.status >= 500 || response.status === 429) {
      this.lost = true;
      return;
    }
    if (method === 'POST') {
      this.registrationRefused = !response.ok;
      return;
    }
    const body = response.ok ? await readObject(response.clone()) : null;
    if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
      const servers = body?.authorization_servers;
      const first: unknown = Array.isArray(servers) ? servers[0] : undefined;
      this.named = isUrl(first) ? first : undefined;
    } else {
      this.metadata = body;
      this.serverOrigin = origin;
    }
  }

  /**
   * Everything needed did answer, and it is no login we can do. Says nothing about
   * endpoints that do not answer or are internal: those are never told apart.
   */
  get isUnsupported(): boolean {
    if (this.metadata === undefined) return false;
    if (this.metadata === null) return !this.lost;
    const {
      authorization_endpoint,
      token_endpoint,
      registration_endpoint,
      response_types_supported,
      code_challenge_methods_supported,
    } = this.metadata;
    return (
      this.registrationRefused ||
      ![authorization_endpoint, token_endpoint, registration_endpoint].every(
        isUrl,
      ) ||
      !includes(response_types_supported, 'code') ||
      !includes(code_challenge_methods_supported, 'S256')
    );
  }

  /**
   * Where the login may go from now on, the app included. Throws when it is not
   * supported, or when one of its places is not https or does not answer `ask`: a dead
   * one, which nobody would notice before it is needed, has to end as an internal one.
   */
  async pin(
    appUrl: string,
    ask: (origin: string) => Promise<void>,
  ): Promise<PinnedPlaces> {
    if (!this.metadata || this.isUnsupported) {
      throw new Error('the app has no login we can use');
    }
    const {
      authorization_endpoint: page,
      token_endpoint,
      registration_endpoint,
      revocation_endpoint,
    } = this.metadata;
    const used = [
      token_endpoint,
      registration_endpoint,
      revocation_endpoint,
    ].filter(isUrl);
    // Only the browser goes to the login page, so it is not among the origins.
    const all = [...used, page as string];
    for (const url of all) assertOrigin(url, null);
    const originOf = (url: string) => new URL(url).origin;
    const asked = new Set(all.map(originOf));
    asked.delete(this.serverOrigin!);
    await Promise.all([...asked].map(ask));
    return {
      origins: [
        ...new Set([
          originOf(appUrl),
          this.serverOrigin!,
          ...used.map(originOf),
        ]),
      ],
      ...(isUrl(revocation_endpoint) && {
        revocationEndpoint: revocation_endpoint,
      }),
    };
  }

  /**
   * Whether the login now belongs somewhere else than the client was registered. An
   * app or auth server that says nothing, maybe for a moment, has not moved.
   */
  hasMoved(client: OAuthClientInformation, appUrl: string): boolean {
    const server = new URL(this.named ?? appUrl).href;
    if (server !== client.authorization_server) return this.named !== undefined;
    const endpoint = this.metadata?.token_endpoint;
    return isUrl(endpoint) && new URL(endpoint).href !== client.token_endpoint;
  }
}

/** Null for anything but a JSON object. Rejects when the body does not arrive. */
async function readObject(
  response: Response,
): Promise<Record<string, unknown> | null> {
  const text = await response.text();
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
