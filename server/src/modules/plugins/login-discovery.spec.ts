import { LoginDiscovery } from './login-discovery.js';

const APP = 'https://app.example/mcp';
const SERVER = 'https://login.example/';
const OF_APP = 'https://app.example/.well-known/oauth-protected-resource/mcp';
const OF_SERVER =
  'https://login.example/.well-known/oauth-authorization-server';
const OPENID = 'https://login.example/.well-known/openid-configuration';

const metadata = (over: object = {}) => ({
  authorization_endpoint: `${SERVER}authorize`,
  token_endpoint: `${SERVER}token`,
  registration_endpoint: `${SERVER}register`,
  response_types_supported: ['code'],
  code_challenge_methods_supported: ['S256'],
  ...over,
});
const client = {
  client_id: 'c',
  authorization_server: SERVER,
  token_endpoint: `${SERVER}token`,
};

/** A status, a body with 200, or 'lost': no answer at all. */
type Answer = number | object | string;

/** What is known after these requests, in order. */
async function after(...requests: [string, Answer, 'POST'?][]) {
  const discovery = new LoginDiscovery();
  for (const [url, answer, method] of requests) {
    const send = discovery.watch(async () => {
      if (answer === 'lost') throw new TypeError('fetch failed');
      if (typeof answer === 'number') {
        return new Response('{}', { status: answer });
      }
      return new Response(
        typeof answer === 'string' ? answer : JSON.stringify(answer),
      );
    });
    await send(url, { method }).catch(() => undefined);
  }
  return discovery;
}

describe('LoginDiscovery.isUnsupported', () => {
  it.each<[string, [string, Answer, 'POST'?][], boolean]>([
    ['nothing was asked', [], false],
    ['only the app answered', [[OF_APP, 404]], false],
    ['all is there', [[OF_SERVER, metadata()]], false],
    [
      'it is found at the second place',
      [
        [OF_SERVER, 404],
        [OPENID, metadata()],
      ],
      false,
    ],
    [
      'there is no metadata',
      [
        [OF_SERVER, 404],
        [OPENID, 404],
      ],
      true,
    ],
    ['a page stands for it', [[OF_SERVER, '<html></html>']], true],
    [
      'one place did not answer',
      [
        [OF_SERVER, 'lost'],
        [OPENID, 404],
      ],
      false,
    ],
    [
      'one place failed',
      [
        [OF_SERVER, 503],
        [OPENID, 404],
      ],
      false,
    ],
    [
      'one place is busy',
      [
        [OF_SERVER, 429],
        [OPENID, 404],
      ],
      false,
    ],
    [
      'the app did not answer',
      [
        [OF_APP, 'lost'],
        [OF_SERVER, 404],
      ],
      false,
    ],
    [
      'there is no registration',
      [[OF_SERVER, metadata({ registration_endpoint: undefined })]],
      true,
    ],
    [
      'an endpoint is no address',
      [[OF_SERVER, metadata({ token_endpoint: 'token' })]],
      true,
    ],
    [
      'there is no code flow',
      [[OF_SERVER, metadata({ response_types_supported: ['token'] })]],
      true,
    ],
    [
      'there is no S256',
      [[OF_SERVER, metadata({ code_challenge_methods_supported: ['plain'] })]],
      true,
    ],
    [
      'PKCE is not mentioned',
      [[OF_SERVER, metadata({ code_challenge_methods_supported: undefined })]],
      true,
    ],
    [
      'we may not register',
      [
        [OF_SERVER, metadata()],
        [`${SERVER}register`, 403, 'POST'],
      ],
      true,
    ],
    [
      'the registration failed',
      [
        [OF_SERVER, metadata()],
        [`${SERVER}register`, 500, 'POST'],
      ],
      false,
    ],
  ])('when %s', async (_what, requests, expected) => {
    expect((await after(...requests)).isUnsupported).toBe(expected);
  });
});

describe('LoginDiscovery.hasMoved', () => {
  const names = (...servers: unknown[]) => ({ authorization_servers: servers });

  it.each<[string, [string, Answer][], boolean]>([
    ['nobody answered', [], false],
    [
      'nothing changed',
      [
        [OF_APP, names(SERVER)],
        [OF_SERVER, metadata()],
      ],
      false,
    ],
    [
      'the server is written without its slash',
      [[OF_APP, names('https://login.example')]],
      false,
    ],
    [
      'another server is named',
      [[OF_APP, names('https://other.example')]],
      true,
    ],
    ['another path is named', [[OF_APP, names(`${SERVER}tenant`)]], true],
    ['the app itself is named', [[OF_APP, names(APP)]], true],
    [
      'the app names none',
      [
        [OF_APP, 404],
        [OF_SERVER, metadata({ token_endpoint: `${APP}/token` })],
      ],
      false,
    ],
    ['the app names no address', [[OF_APP, names(7)]], false],
    [
      'the tokens come from elsewhere',
      [
        [OF_APP, names(SERVER)],
        [
          OF_SERVER,
          metadata({ token_endpoint: 'https://other.example/token' }),
        ],
      ],
      true,
    ],
    [
      'the server has no metadata',
      [
        [OF_APP, names(SERVER)],
        [OF_SERVER, 404],
      ],
      false,
    ],
  ])('when %s', async (_what, requests, expected) => {
    expect((await after(...requests)).hasMoved(client, APP)).toBe(expected);
  });

  it('compares with the app when that was its own auth server', async () => {
    const own = {
      client_id: 'c',
      authorization_server: APP,
      token_endpoint: 'https://app.example/token',
    };
    const place = 'https://app.example/.well-known/oauth-authorization-server';
    const at = (token_endpoint: string) =>
      after([OF_APP, 404], [place, metadata({ token_endpoint })]);
    expect((await at(own.token_endpoint)).hasMoved(own, APP)).toBe(false);
    expect((await at(`${SERVER}token`)).hasMoved(own, APP)).toBe(true);
  });
});
