import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

type Call = 'metadata' | 'register' | 'exchange' | 'refresh' | 'revoke';

/** What a request to the token endpoint gets instead of an answer from the rules. */
type Forced = { status: number; body: string } | 'drop';

/** What the browser brings back to `/plugins/callback`. */
export interface CallbackParams {
  state: string;
  code?: string;
  iss?: string;
  error?: string;
}

export interface FakeAuthServer {
  url: string;
  /** Where it really listens. */
  local: string;
  /** Method and path of every request, in order. */
  requests: string[];
  calls: Record<Call, number>;
  /** Bodies of the registrations and of the requests to revoke. */
  registrations: Record<string, unknown>[];
  revocations: Record<string, string>[];
  /** Every token, code, verifier and state seen so far. */
  secrets: Set<string>;
  /** Seconds a new access token lives. */
  expiresIn: number;
  /** Fields that replace those of the server metadata. */
  metadata: Record<string, unknown>;
  /** Its metadata is that of OpenID Connect, and nowhere else. */
  openIdOnly: boolean;
  /** In place of the server metadata, and of the answer to a registration. */
  discovery: Forced | null;
  registration: Forced | null;
  exchange: Forced | null;
  refresh: Forced | null;
  /** The answer of an exchange or a refresh is made at once and sent after this. */
  held: Promise<void> | null;
  /** New clients get a secret and have to show it. */
  confidential: boolean;
  revokeHangs: boolean;
  /** Whether an app should take this access token. */
  accepts(token: string | undefined): boolean;
  /** Makes every access token given so far worthless; refresh tokens stay. */
  dropAccessTokens(): void;
  /** The browser at the login page: follows the url and allows, or cancels. */
  visit(url: string, answer?: 'allow' | 'deny'): Promise<CallbackParams>;
  close(): Promise<void>;
}

const json = (value: unknown, status = 200) => ({
  status,
  body: JSON.stringify(value),
});
export const oauthError = (error: string, status = 400) =>
  json({ error }, status);

/**
 * An OAuth 2.1 server on this machine: registration, PKCE, rotation, revocation.
 * `publicUrl` is what it calls itself when it stands behind `publicHosts`.
 */
export async function startFakeAuthServer(
  publicUrl?: string,
): Promise<FakeAuthServer> {
  const clients = new Map<string, string[]>();
  const codes = new Map<string, URLSearchParams>();
  const access = new Set<string>();
  const refreshTokens = new Set<string>();
  const clientSecrets = new Map<string, string>();

  const secret = () => {
    const value = randomBytes(24).toString('base64url');
    fake.secrets.add(value);
    return value;
  };
  const issue = () => {
    const tokens = { access_token: secret(), refresh_token: secret() };
    access.add(tokens.access_token);
    refreshTokens.add(tokens.refresh_token);
    return json({
      ...tokens,
      token_type: 'bearer',
      expires_in: fake.expiresIn,
    });
  };

  /** Whether a confidential client shows its secret; a public one has none. */
  const isClient = (form: URLSearchParams) =>
    clientSecrets.get(form.get('client_id')!) ===
    (form.get('client_secret') ?? undefined);

  function authorize(query: URLSearchParams): string {
    const target = new URL(query.get('redirect_uri')!);
    const known = clients.get(query.get('client_id')!);
    if (!known?.includes(target.href)) throw new Error('unknown client');
    if (query.get('code_challenge_method') !== 'S256') throw new Error('PKCE');
    fake.secrets.add(query.get('state')!);
    target.searchParams.set('state', query.get('state')!);
    target.searchParams.set('iss', fake.url);
    if (query.get('answer') === 'deny') {
      target.searchParams.set('error', 'access_denied');
    } else {
      const code = secret();
      codes.set(code, query);
      target.searchParams.set('code', code);
    }
    return target.href;
  }

  function exchange(form: URLSearchParams) {
    const verifier = form.get('code_verifier') ?? '';
    fake.secrets.add(verifier);
    const asked = codes.get(form.get('code')!);
    codes.delete(form.get('code')!);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return isClient(form) &&
      asked?.get('code_challenge') === challenge &&
      asked.get('client_id') === form.get('client_id') &&
      asked.get('redirect_uri') === form.get('redirect_uri')
      ? issue()
      : oauthError('invalid_grant');
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, fake.url);
    fake.requests.push(`${req.method} ${url.pathname}`);
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk as string;
    const send = (answer: Forced) => {
      if (answer === 'drop') {
        res.destroy();
        return;
      }
      res
        .writeHead(answer.status, { 'content-type': 'application/json' })
        .end(answer.body);
    };

    const discovery = fake.openIdOnly
      ? '/.well-known/openid-configuration'
      : '/.well-known/oauth-authorization-server';
    if (url.pathname === discovery) {
      fake.calls.metadata += 1;
      if (fake.discovery) return send(fake.discovery);
      send(
        json({
          issuer: fake.url,
          authorization_endpoint: `${fake.url}/authorize`,
          token_endpoint: `${fake.url}/token`,
          registration_endpoint: `${fake.url}/register`,
          revocation_endpoint: `${fake.url}/revoke`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: [
            fake.confidential ? 'client_secret_post' : 'none',
          ],
          ...(fake.openIdOnly && {
            jwks_uri: `${fake.url}/keys`,
            subject_types_supported: ['public'],
            id_token_signing_alg_values_supported: ['RS256'],
          }),
          ...fake.metadata,
        }),
      );
    } else if (url.pathname === '/register') {
      fake.calls.register += 1;
      if (fake.registration) return send(fake.registration);
      const client = JSON.parse(body) as { redirect_uris: string[] };
      fake.registrations.push({ ...client });
      const client_id = `client-${clients.size + 1}`;
      clients.set(client_id, client.redirect_uris);
      if (!fake.confidential) return send(json({ ...client, client_id }, 201));
      const client_secret = secret();
      clientSecrets.set(client_id, client_secret);
      send(json({ ...client, client_id, client_secret }, 201));
    } else if (url.pathname === '/authorize') {
      res.writeHead(302, { location: authorize(url.searchParams) }).end();
    } else if (url.pathname === '/token') {
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'refresh_token') {
        fake.calls.refresh += 1;
        if (fake.refresh) return send(fake.refresh);
        if (!isClient(form)) return send(oauthError('invalid_client', 401));
        // Each one works once.
        const known = refreshTokens.delete(form.get('refresh_token')!);
        const answer = known ? issue() : oauthError('invalid_grant');
        await fake.held;
        return send(answer);
      }
      fake.calls.exchange += 1;
      const answer = fake.exchange ?? exchange(form);
      await fake.held;
      send(answer);
    } else if (url.pathname === '/revoke') {
      fake.calls.revoke += 1;
      const asked = new URLSearchParams(body);
      if (!isClient(asked)) return send(oauthError('invalid_client', 401));
      const form = Object.fromEntries(asked);
      fake.revocations.push(form);
      if (fake.revokeHangs) return;
      access.delete(form.token!);
      refreshTokens.delete(form.token!);
      send(json({}));
    } else {
      send(json({}, 404));
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => res.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const fake: FakeAuthServer = {
    url: publicUrl ?? local,
    local,
    requests: [],
    calls: { metadata: 0, register: 0, exchange: 0, refresh: 0, revoke: 0 },
    registrations: [],
    revocations: [],
    secrets: new Set(),
    expiresIn: 3600,
    metadata: {},
    openIdOnly: false,
    discovery: null,
    registration: null,
    exchange: null,
    refresh: null,
    held: null,
    confidential: false,
    revokeHangs: false,
    accepts: (token) => token !== undefined && access.has(token),
    dropAccessTokens: () => access.clear(),
    async visit(url, answer = 'allow') {
      const { pathname, search } = new URL(url);
      const page = await fetch(
        `${local}${pathname}${search}&answer=${answer}`,
        {
          redirect: 'manual',
        },
      );
      const back = new URL(page.headers.get('location')!);
      return Object.fromEntries(back.searchParams) as unknown as CallbackParams;
    },
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  return fake;
}
