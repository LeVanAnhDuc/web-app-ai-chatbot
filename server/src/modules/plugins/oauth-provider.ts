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
}

/** What a finished one leaves, stored encrypted with its app. */
export interface AppLogin {
  client: OAuthClientInformation;
  tokens: OAuthTokens;
  /** Milliseconds; null when the app did not say how long the token lives. */
  expiresAt: number | null;
}

/** An app sent us somewhere its package does not allow. */
export class ForeignOriginError extends Error {
  override readonly name = 'ForeignOriginError';
}

/**
 * Only https, as `blob:` urls have the origin of the address inside them. http is for
 * the fake servers of the tests: a package can only name https origins.
 */
export function assertOrigin(
  url: string | URL,
  allowed: ReadonlySet<string>,
): void {
  const { protocol, hostname, origin } = new URL(url);
  const isWeb =
    protocol === 'https:' ||
    (protocol === 'http:' && LOOPBACK_HOSTS.has(hostname));
  if (!isWeb || !allowed.has(origin)) {
    throw new ForeignOriginError('the package does not allow this origin');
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
    protected readonly allowed: ReadonlySet<string>,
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

  abstract clientInformation(): OAuthClientInformation | undefined;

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
    allowed: ReadonlySet<string>,
    private readonly newState: string,
  ) {
    super(redirectUrl, allowed);
  }

  state(): string {
    return this.newState;
  }

  clientInformation(): OAuthClientInformation | undefined {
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
    allowed: ReadonlySet<string>,
    private readonly client: OAuthClientInformation,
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
    this.login = { client: this.client, tokens, expiresAt };
  }
}

/** Exchanges the code of a login that came back. */
export class FinishProvider extends TokenProvider {
  constructor(
    redirectUrl: string,
    allowed: ReadonlySet<string>,
    private readonly pending: PendingLogin,
  ) {
    super(redirectUrl, allowed, pending.client);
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
    allowed: ReadonlySet<string>,
    private readonly old: AppLogin,
  ) {
    super(redirectUrl, allowed, old.client);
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
