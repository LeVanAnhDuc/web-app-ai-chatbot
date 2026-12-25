import type {
  OAuthClientInformation,
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthTokens,
} from '@ai-sdk/mcp';

import { LOOPBACK_HOSTS } from './outbound-fetch.js';

/** What a started login has to remember, stored encrypted with its flow. */
export interface PendingLogin {
  client: OAuthClientInformation;
  verifier: string;
  /** Set for a custom app only: where all later requests about the login may go. */
  origins?: string[];
}

/** What a finished one leaves, stored encrypted with its app. */
export interface AppLogin {
  client: OAuthClientInformation;
  tokens: OAuthTokens;
  /** Milliseconds; null when the app did not say how long the token lives. */
  expiresAt: number | null;
  /** As in the PendingLogin it came from. */
  origins?: string[];
}

/** An app sent us somewhere its package, or the start of its login, does not allow. */
export class ForeignOriginError extends Error {
  override readonly name = 'ForeignOriginError';
}

/** Null: any https origin, as while the login of a custom app begins. */
export type AllowedOrigins = ReadonlySet<string> | null;

/**
 * Only https, as `blob:` urls have the origin of the address inside them. http is for
 * the fake servers of the tests: a package can only name https origins.
 */
export function assertOrigin(url: string | URL, allowed: AllowedOrigins): void {
  const { protocol, hostname, origin } = new URL(url);
  const isAllowed = allowed
    ? allowed.has(origin) &&
      (protocol === 'https:' ||
        (protocol === 'http:' && LOOPBACK_HOSTS.has(hostname)))
    : protocol === 'https:';
  if (!isAllowed) throw new ForeignOriginError('this origin is not allowed');
}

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
   * The origins the login needs besides the app's own. Throws when it is not
   * supported, or when one of its places is not https or does not answer `ask`: a dead
   * one, which nobody would notice before it is needed, has to end as an internal one.
   */
  async origins(ask: (origin: string) => Promise<void>): Promise<string[]> {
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
    return [...new Set([this.serverOrigin!, ...used.map(originOf)])];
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

/**
 * What `auth()` of the MCP library asks us. Each of the three things we use it for
 * has its own provider below; whatever does not belong to that thing throws, so the
 * library cannot turn one into another.
 */
abstract class AppOAuthProvider implements OAuthClientProvider {
  constructor(
    readonly redirectUrl: string,
    protected readonly allowed: AllowedOrigins,
  ) {}

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'AI Chatbot',
      redirect_uris: [this.redirectUrl],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  validateAuthorizationServerURL(_app: string | URL, server: string | URL) {
    assertOrigin(server, this.allowed);
  }

  abstract clientInformation():
    | OAuthClientInformation
    | undefined
    | Promise<OAuthClientInformation | undefined>;

  tokens(): OAuthTokens | undefined {
    return undefined;
  }

  saveTokens(_tokens: OAuthTokens): void {
    throw new Error('no tokens are expected here');
  }

  redirectToAuthorization(_url: URL): void {
    throw new Error('no login may start here');
  }

  saveCodeVerifier(_verifier: string): void {
    throw new Error('no login may start here');
  }

  codeVerifier(): string {
    throw new Error('no login is being finished here');
  }
}

/** Registers a client and ends with `authorizationUrl`. */
export class BeginProvider extends AppOAuthProvider {
  authorizationUrl?: URL;
  private client?: OAuthClientInformation;
  private verifier?: string;

  constructor(
    redirectUrl: string,
    allowed: AllowedOrigins,
    private readonly newState: string,
    /** Runs when the auth server is known. A client is only registered after it. */
    private readonly beforeRegistration?: () => Promise<void>,
  ) {
    super(redirectUrl, allowed);
  }

  state(): string {
    return this.newState;
  }

  async clientInformation(): Promise<OAuthClientInformation | undefined> {
    if (!this.client) await this.beforeRegistration?.();
    return this.client;
  }

  /** The library adds the auth server and its token endpoint before it saves. */
  saveClientInformation(client: OAuthClientInformation): void {
    if (client.token_endpoint) {
      assertOrigin(client.token_endpoint, this.allowed);
    }
    this.client = client;
  }

  override saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  override redirectToAuthorization(url: URL): void {
    assertOrigin(url, this.allowed);
    this.authorizationUrl = url;
  }

  get pending(): PendingLogin {
    return { client: this.client!, verifier: this.verifier! };
  }
}

/** Holds the tokens it was given as a login. */
abstract class TokenProvider extends AppOAuthProvider {
  login?: AppLogin;

  constructor(
    redirectUrl: string,
    allowed: AllowedOrigins,
    private readonly client: OAuthClientInformation,
    private readonly origins: string[] | undefined,
  ) {
    super(redirectUrl, allowed);
  }

  clientInformation(): OAuthClientInformation {
    return this.client;
  }

  override saveTokens(tokens: OAuthTokens): void {
    const expiresAt =
      tokens.expires_in === undefined
        ? null
        : Date.now() + tokens.expires_in * 1000;
    const { client, origins } = this;
    this.login = { client, tokens, expiresAt, ...(origins && { origins }) };
  }
}

/** Exchanges the code of a login that came back. */
export class FinishProvider extends TokenProvider {
  constructor(
    redirectUrl: string,
    allowed: AllowedOrigins,
    private readonly pending: PendingLogin,
  ) {
    super(redirectUrl, allowed, pending.client, pending.origins);
  }

  override codeVerifier(): string {
    return this.pending.verifier;
  }
}

/**
 * Refreshes tokens and does nothing else. The library answers a refresh that failed
 * with a new login; both ways it takes there end in a throw, before a request.
 */
export class RefreshProvider extends TokenProvider {
  constructor(
    redirectUrl: string,
    allowed: AllowedOrigins,
    private readonly old: AppLogin,
  ) {
    super(redirectUrl, allowed, old.client, old.origins);
  }

  override tokens(): OAuthTokens {
    return this.old.tokens;
  }

  state(): string {
    throw new Error('the refresh failed');
  }

  invalidateCredentials(): void {
    throw new Error('the refresh was refused');
  }
}
