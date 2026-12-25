import type {
  OAuthClientInformation,
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthTokens,
} from '@ai-sdk/mcp';

import { LOOPBACK_HOSTS } from './outbound-fetch.js';

/**
 * What was found out when the login of a custom app began. Missing for a package, which
 * says itself where its login may go.
 */
export interface PinnedPlaces {
  /** Where all later requests about the login may go. */
  origins?: string[];
  /** Missing as well when the auth server has none. */
  revocationEndpoint?: string;
}

/** What a started login has to remember, stored encrypted with its flow. */
export interface PendingLogin extends PinnedPlaces {
  client: OAuthClientInformation;
  verifier: string;
}

/** What a finished one leaves, stored encrypted with its app. */
export interface AppLogin extends PinnedPlaces {
  client: OAuthClientInformation;
  tokens: OAuthTokens;
  /** Milliseconds; null when the app did not say how long the token lives. */
  expiresAt: number | null;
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
    private readonly started: PendingLogin | AppLogin,
  ) {
    super(redirectUrl, allowed);
  }

  clientInformation(): OAuthClientInformation {
    return this.started.client;
  }

  override saveTokens(tokens: OAuthTokens): void {
    const expiresAt =
      tokens.expires_in === undefined
        ? null
        : Date.now() + tokens.expires_in * 1000;
    const { client, origins, revocationEndpoint } = this.started;
    this.login = {
      client,
      tokens,
      expiresAt,
      ...(origins && { origins }),
      ...(revocationEndpoint && { revocationEndpoint }),
    };
  }
}

/** Exchanges the code of a login that came back. */
export class FinishProvider extends TokenProvider {
  constructor(
    redirectUrl: string,
    allowed: AllowedOrigins,
    private readonly pending: PendingLogin,
  ) {
    super(redirectUrl, allowed, pending);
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
    super(redirectUrl, allowed, old);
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
