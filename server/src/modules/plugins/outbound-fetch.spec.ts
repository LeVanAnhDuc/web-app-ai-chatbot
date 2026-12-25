import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createOutboundFetch } from './outbound-fetch.js';

/** Set by a test: the guarded fetch then reaches this server for any host. */
const guarded = vi.hoisted(() => ({ origin: '' }));
vi.mock('guarded-fetch', async (importActual) => {
  const actual = await importActual<typeof import('guarded-fetch')>();
  return {
    ...actual,
    createGuardedFetch: (options: object) => {
      const { origin } = guarded;
      if (!origin) return actual.createGuardedFetch(options);
      const send = actual.createGuardedFetch({
        ...options,
        trustedOrigins: [origin],
      });
      return (input: string | URL, init?: RequestInit) =>
        send(origin + new URL(input).pathname, init);
    },
  };
});

const LIMIT = 2 * 1024 * 1024;

let server: Server;
let origin: string;
let requests: string[];
let connections: number;

function handle(req: IncomingMessage, res: ServerResponse): void {
  requests.push(req.url ?? '');
  if (req.url === '/redirect') {
    res.writeHead(302, { location: '/ok' }).end();
  } else if (req.url === '/big') {
    res.end(Buffer.alloc(LIMIT + 1, 'a'));
  } else if (req.url === '/limit') {
    res.end(Buffer.alloc(LIMIT, 'a'));
  } else {
    res.writeHead(201, { 'x-kept': 'yes' }).end('ok');
  }
}

beforeAll(async () => {
  server = createServer(handle);
  server.on('connection', () => {
    connections += 1;
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  requests = [];
  connections = 0;
});

describe('createOutboundFetch without loopback', () => {
  const fetch = createOutboundFetch({ allowLoopback: false });

  it('refuses a plain http loopback url before connecting', async () => {
    await expect(fetch(`${origin}/ok`)).rejects.toThrow(TypeError);
    expect(connections).toBe(0);
  });

  it('refuses an https loopback address at connect time', async () => {
    await expect(
      fetch(`${origin.replace('http:', 'https:')}/ok`),
    ).rejects.toMatchObject({ code: 'hostname_unsafe' });
    expect(connections).toBe(0);
  });

  it('refuses a public http url', async () => {
    await expect(fetch('http://example.com/')).rejects.toThrow(/https/);
  });
});

describe('createOutboundFetch to a public address', () => {
  beforeEach(() => {
    guarded.origin = origin;
  });
  afterEach(() => {
    guarded.origin = '';
  });

  it.each(['error', 'follow', 'manual', undefined] as const)(
    'refuses a redirect when the caller asks for %s',
    async (redirect) => {
      const fetch = createOutboundFetch({ allowLoopback: false });

      expect((await fetch('https://app.example/ok')).status).toBe(201);
      await expect(
        fetch('https://app.example/redirect', { redirect }),
      ).rejects.toThrow(TypeError);
      expect(requests).toEqual(['/ok', '/redirect']);
    },
  );
});

describe('createOutboundFetch that shows redirects', () => {
  it('gives the redirect itself and does not follow it', async () => {
    const fetch = createOutboundFetch({
      allowLoopback: true,
      redirect: 'manual',
    });
    expect((await fetch(`${origin}/redirect`)).status).toBe(302);
    expect(requests).toEqual(['/redirect']);
  });
});

describe('createOutboundFetch with loopback', () => {
  const fetch = createOutboundFetch({ allowLoopback: true });

  it('reaches a loopback server and keeps the response', async () => {
    const response = await fetch(`${origin}/ok`);

    expect(response.status).toBe(201);
    expect(response.headers.get('x-kept')).toBe('yes');
    expect(await response.text()).toBe('ok');
  });

  it('refuses a redirect', async () => {
    await expect(fetch(`${origin}/redirect`)).rejects.toThrow(TypeError);
    expect(requests).toEqual(['/redirect']);
  });

  it('refuses a redirect even when the caller asks to follow it', async () => {
    await expect(
      fetch(new URL(`${origin}/redirect`), { redirect: 'follow' }),
    ).rejects.toThrow(TypeError);
    expect(requests).toEqual(['/redirect']);
  });

  it('reads a body of exactly 2 MB', async () => {
    const response = await fetch(`${origin}/limit`);

    expect((await response.text()).length).toBe(LIMIT);
  });

  it('errors while reading a body over 2 MB', async () => {
    const response = await fetch(`${origin}/big`);

    await expect(response.text()).rejects.toThrow(/2 MB/);
  });

  it('still refuses http to a host that is not loopback', async () => {
    await expect(fetch('http://192.168.1.10/')).rejects.toThrow(/https/);
    await expect(fetch('http://127.0.0.1.nip.io/')).rejects.toThrow(/https/);
  });
});
