import { createServer } from 'node:http';
import type { RequestListener, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startFakeMcp } from '../../../test/utils/fake-mcp.js';
import type { FakeTool } from '../../../test/utils/fake-mcp.js';
import type { Env } from '../../config/env.js';
import { McpClientService, PluginCallError } from './mcp-client.service.js';

const CUT = '[cut: the result was longer]';
const schema = {
  type: 'object',
  properties: { q: { type: 'string' } },
  required: ['q'],
};

function tool(name: string, run: FakeTool['run']): FakeTool {
  return { name, description: `The ${name} tool`, inputSchema: schema, run };
}

let fake: Awaited<ReturnType<typeof startFakeMcp>>;
let plain: Server | undefined;

function service(nodeEnv: Env['NODE_ENV'] = 'test'): McpClientService {
  return new McpClientService({ NODE_ENV: nodeEnv } as Env);
}

function impatient(): McpClientService {
  return Object.assign(service(), { timeoutMs: 200 });
}

function call(name: string, client = service()): Promise<string> {
  return client.callTool(
    { url: fake.url },
    name,
    { q: 'x' },
    new AbortController().signal,
  );
}

async function listen(handler: RequestListener): Promise<string> {
  plain = createServer(handler);
  await new Promise<void>((resolve) => plain?.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(plain.address() as AddressInfo).port}/mcp`;
}

const never = () => new Promise<string>(() => {});

function reply(res: ServerResponse, message: object, status = 200): void {
  res
    .writeHead(status, { 'content-type': 'application/json' })
    .end(JSON.stringify({ jsonrpc: '2.0', ...message }));
}

/**
 * A server whose answer to `tools/call` is up to the test. `stateless` speaks
 * the 2026-07-28 protocol, otherwise the one that starts with `initialize`.
 */
function listenRpc(
  onCall: (res: ServerResponse, id: number) => void,
  { stateless = false } = {},
): Promise<string> {
  return listen((req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { id, method, params } = JSON.parse(body) as {
        id?: number;
        method: string;
        params?: { protocolVersion?: string };
      };
      const capabilities = { tools: {} };
      if (id === undefined) {
        res.writeHead(202).end();
      } else if (method === 'tools/call') {
        onCall(res, id);
      } else if (method === 'server/discover' && stateless) {
        const supportedVersions = ['2026-07-28'];
        reply(res, {
          id,
          result: { resultType: 'complete', supportedVersions, capabilities },
        });
      } else if (method === 'initialize') {
        const serverInfo = { name: 'rpc', version: '1.0.0' };
        const protocolVersion = params?.protocolVersion;
        reply(res, {
          id,
          result: { protocolVersion, capabilities, serverInfo },
        });
      } else {
        reply(res, {
          id,
          error: { code: -32601, message: 'Method not found' },
        });
      }
    });
  });
}

function events(res: ServerResponse): ServerResponse {
  return res.writeHead(200, { 'content-type': 'text/event-stream' });
}

function event(id: number, text: string): string {
  const result = { content: [{ type: 'text', text }] };
  return `data: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`;
}

function callRpc(url: string): Promise<string> {
  return service().callTool(
    { url },
    'search',
    {},
    new AbortController().signal,
  );
}

beforeEach(async () => {
  fake = await startFakeMcp();
});
afterEach(async () => {
  await fake.close();
  plain?.closeAllConnections();
  plain?.close();
  plain = undefined;
});

describe('McpClientService.listTools', () => {
  it('cleans every key and string of an input schema', async () => {
    const bad = '\u0000\ud800';
    fake.setTools([
      {
        ...tool('search', () => 'ok'),
        inputSchema: {
          type: 'object',
          properties: {
            [`q${bad}`]: { type: 'string', enum: [`a${bad}`, '\u{1f600}'] },
          },
          required: [`q${bad}`],
          minProperties: 1,
          additionalProperties: false,
          default: null,
        },
      },
    ]);

    const {
      tools: [listed],
    } = await service().listTools({ url: fake.url });

    expect(listed!.inputSchema).toEqual({
      type: 'object',
      properties: { q: { type: 'string', enum: ['a', '\u{1f600}'] } },
      required: ['q'],
      minProperties: 1,
      additionalProperties: false,
      default: null,
    });
  });

  it('returns the definitions of the app', async () => {
    fake.setTools([tool('search', () => '')]);

    await expect(service().listTools({ url: fake.url })).resolves.toEqual({
      tools: [
        { name: 'search', description: 'The search tool', inputSchema: schema },
      ],
      isCut: false,
    });
  });

  it('joins the pages of an app', async () => {
    const names = ['a', 'b', 'c', 'd', 'e'];
    fake.setTools(names.map((name) => tool(name, () => '')));
    fake.setPageSize(2);

    const { tools, isCut } = await service().listTools({ url: fake.url });

    expect(tools.map(({ name }) => name)).toEqual(names);
    expect(isCut).toBe(false);
  });

  it('asks for 10 pages, not for an 11th, and says so', async () => {
    fake.setTools(
      Array.from({ length: 11 }, (_, i) => tool(`t${i}`, () => '')),
    );
    fake.setPageSize(1);

    const listed = await service().listTools({ url: fake.url });
    expect(listed.tools).toHaveLength(10);
    expect(listed.isCut).toBe(true);
    expect(fake.methods.filter((m) => m === 'tools/list')).toHaveLength(10);

    fake.setPageSize(2);
    expect((await service().listTools({ url: fake.url })).isCut).toBe(false);
  });

  it('keeps of the annotations only the claim to be read-only', async () => {
    fake.setTools(
      [
        { readOnlyHint: true, title: 'T', destructiveHint: false },
        { readOnlyHint: false },
        { idempotentHint: true },
      ].map((annotations, i) => ({ ...tool(`t${i}`, () => ''), annotations })),
    );

    const {
      tools: [reads, writes, silent],
    } = await service().listTools({ url: fake.url });

    expect(reads).toEqual({
      name: 't0',
      description: 'The t0 tool',
      inputSchema: schema,
      readOnly: true,
    });
    expect(writes).not.toHaveProperty('readOnly');
    expect(silent).not.toHaveProperty('readOnly');
  });

  it('tells a 401 without a token as NEEDS_AUTH only when asked to', async () => {
    fake.protect({ authServer: 'http://127.0.0.1:1', accepts: () => false });

    await expect(
      service().listTools({ url: fake.url, mayNeedLogin: true }),
    ).rejects.toMatchObject({ code: 'NEEDS_AUTH' });
    const asked = fake.methods.length;
    await expect(service().listTools({ url: fake.url })).rejects.toMatchObject({
      code: 'NOT_MCP',
    });
    // There is no other token to try, so neither asked twice.
    expect(fake.methods).toHaveLength(2 * asked);
  });

  it('gives TIMEOUT when the app never answers', async () => {
    const url = await listen(() => {});

    await expect(impatient().listTools({ url })).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
  });

  it('gives UNREACHABLE when nothing listens', async () => {
    await fake.close();

    await expect(service().listTools({ url: fake.url })).rejects.toMatchObject({
      name: 'PluginCallError',
      code: 'UNREACHABLE',
    });
  });

  it('gives NOT_MCP for a web page', async () => {
    const url = await listen((_, res) => {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>');
    });

    await expect(service().listTools({ url })).rejects.toMatchObject({
      code: 'NOT_MCP',
    });
  });

  it('gives UNREACHABLE when the app is failing', async () => {
    const url = await listen((_, res) => {
      res.writeHead(503).end('down');
    });

    await expect(service().listTools({ url })).rejects.toMatchObject({
      code: 'UNREACHABLE',
    });
  });

  it('does not reach a loopback address outside the tests', async () => {
    let requests = 0;
    const url = await listen((_, res) => {
      requests += 1;
      res.end();
    });

    await expect(
      service('production').listTools({ url }),
    ).rejects.toMatchObject({
      code: 'UNREACHABLE',
    });
    expect(requests).toBe(0);
  });
});

describe('McpClientService.callTool', () => {
  it('sends the arguments and returns the text parts joined', async () => {
    fake.setTools([
      tool('search', () => ({
        content: [
          { type: 'text', text: 'one' },
          { type: 'text', text: 'two' },
        ],
      })),
    ]);

    await expect(call('search')).resolves.toBe('one\ntwo');
    expect(fake.calls).toEqual([{ name: 'search', args: { q: 'x' } }]);
  });

  it('replaces parts that are not text with a note', async () => {
    fake.setTools([
      tool('draw', () => ({
        content: [
          { type: 'text', text: 'here' },
          { type: 'image', data: 'aGk=', mimeType: 'image/png' },
          { type: 'resource_link', uri: 'file:///a', name: 'a' },
        ],
      })),
    ]);

    await expect(call('draw')).resolves.toBe(
      'here\n[image omitted]\n[file omitted]',
    );
  });

  it('keeps a result of 16 000 characters whole', async () => {
    fake.setTools([tool('long', () => 'a'.repeat(16_000))]);

    await expect(call('long')).resolves.toBe('a'.repeat(16_000));
  });

  it('cuts a longer result to 16 000 characters and says so', async () => {
    fake.setTools([tool('long', () => 'a'.repeat(16_001))]);

    const result = await call('long');

    expect(result).toHaveLength(16_000);
    expect(result.endsWith(`a\n${CUT}`)).toBe(true);
  });

  it('removes lone surrogates and U+0000, also one the cut splits', async () => {
    const head = 16_000 - CUT.length - 2;
    fake.setTools([
      tool('dirty', () => 'a\u0000b\ud800c\udc00d😀'),
      tool('split', () => `${'a'.repeat(head)}😀${'a'.repeat(100)}`),
    ]);

    await expect(call('dirty')).resolves.toBe('abcd😀');
    await expect(call('split')).resolves.toBe(`${'a'.repeat(head)}\n${CUT}`);
  });

  it('gives APP_ERROR with at most 500 characters of the app text', async () => {
    fake.setTools([
      tool('fail', () => ({ isError: true, text: 'e'.repeat(600) })),
    ]);

    await expect(call('fail')).rejects.toMatchObject({
      code: 'APP_ERROR',
      message: 'e'.repeat(500),
    });
  });

  it('gives APP_ERROR when the app refuses the request', async () => {
    fake.setTools([tool('search', () => '')]);

    await expect(call('missing')).rejects.toMatchObject({
      code: 'APP_ERROR',
      message: 'Unknown tool',
    });
  });

  it('gives TIMEOUT when the tool does not answer in time', async () => {
    fake.setTools([tool('slow', never)]);

    await expect(call('slow', impatient())).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
    expect(fake.calls).toHaveLength(1);
  });

  it('gives UNREADABLE for an answer over 2 MB', async () => {
    fake.setTools([tool('huge', () => 'a'.repeat(3 * 1024 * 1024))]);

    await expect(call('huge')).rejects.toMatchObject({ code: 'UNREADABLE' });
  });

  // The client wraps network errors only on the stateless protocol (2026-07-28).
  it('gives UNREACHABLE when a stateless app drops the call', async () => {
    const url = await listenRpc((res) => res.destroy(), { stateless: true });

    await expect(callRpc(url)).rejects.toMatchObject({ code: 'UNREACHABLE' });
  });

  // Without this the client sends the call again, up to 10 more times.
  it('sends tools/call once even when the app asks for it again', async () => {
    let posts = 0;
    const url = await listenRpc(
      (res, id) => {
        posts += 1;
        const result = { resultType: 'input_required', requestState: 's' };
        reply(res, { id, result });
      },
      { stateless: true },
    );

    await expect(callRpc(url)).rejects.toMatchObject({
      name: 'PluginCallError',
      code: 'UNREADABLE',
      message: 'the app asked for the call to be sent again',
    });
    expect(posts).toBe(1);
  });

  it('reads an answer sent as an event stream', async () => {
    const url = await listenRpc((res, id) => {
      events(res).end(event(id, 'streamed'));
    });

    await expect(callRpc(url)).resolves.toBe('streamed');
  });

  it('gives UNREADABLE for an event stream over 2 MB', async () => {
    const url = await listenRpc((res, id) => {
      events(res).end(event(id, 'a'.repeat(3 * 1024 * 1024)));
    });

    await expect(callRpc(url)).rejects.toMatchObject({
      code: 'UNREADABLE',
      message: 'the answer of the app was unreadable',
    });
  });

  it('does not pass off the text of the library as that of the app', async () => {
    const url = await listenRpc((res) => {
      events(res).end();
    });

    await expect(callRpc(url)).rejects.toMatchObject({
      code: 'UNREADABLE',
      message: 'the answer of the app was unreadable',
    });
  });

  it('keeps the message of a JSON-RPC error sent with HTTP 500', async () => {
    const url = await listenRpc((res, id) => {
      reply(
        res,
        { id, error: { code: -32603, message: 'index is down' } },
        500,
      );
    });

    await expect(callRpc(url)).rejects.toMatchObject({
      code: 'APP_ERROR',
      message: 'index is down',
    });
  });

  it('rejects at once, calling nothing, when already aborted', async () => {
    fake.setTools([tool('search', () => '')]);
    const reason = new Error('stopped');

    await expect(
      service().callTool(
        { url: fake.url },
        'search',
        {},
        AbortSignal.abort(reason),
      ),
    ).rejects.toBe(reason);
    expect(fake.calls).toEqual([]);
  });

  it('rejects at once when aborted while the tool runs', async () => {
    const controller = new AbortController();
    const reason = new Error('stopped');
    fake.setTools([
      tool('slow', () => {
        controller.abort(reason);
        return never();
      }),
    ]);

    await expect(
      service().callTool({ url: fake.url }, 'slow', {}, controller.signal),
    ).rejects.toBe(reason);
  });

  it('says when the call leaves, so a stop can be told apart', async () => {
    const reason = new Error('stopped');
    const stopAt = async (method: string) => {
      const controller = new AbortController();
      fake.setTools([tool('search', never)]);
      fake.protect({
        authServer: 'http://127.0.0.1:1',
        accepts: (_token, at) => {
          if (at === method) controller.abort(reason);
          return true;
        },
      });
      const onSent = vi.fn();
      await expect(
        service().callTool(
          { url: fake.url },
          'search',
          {},
          controller.signal,
          onSent,
        ),
      ).rejects.toBe(reason);
      fake.protect(null);
      return onSent.mock.calls.length;
    };
    expect(await stopAt('initialize')).toBe(0);
    expect(await stopAt('tools/call')).toBe(1);
  });
});

describe('McpClientService with a login', () => {
  /** An app that takes only `good`; `methods` limits which requests it checks. */
  const protect = (good: string, only?: string) =>
    fake.protect({
      authServer: 'http://127.0.0.1:1',
      accepts: (token, method) =>
        token === good || (only !== undefined && method !== only),
    });
  /** Gives `old` first and `next` once that was refused. */
  const tokens = (old: string, next: string) =>
    vi.fn(async (rejected?: string) => (rejected === old ? next : old));
  const run = (token: (rejected?: string) => Promise<string>) =>
    service().callTool(
      { url: fake.url, token },
      'search',
      {},
      new AbortController().signal,
    );
  const sentCalls = () =>
    fake.methods.filter((method) => method === 'tools/call');

  beforeEach(() => {
    fake.setTools([tool('search', () => 'found')]);
  });

  it('sends the token with every request', async () => {
    protect('t1');
    const token = tokens('t1', 't2');

    await expect(run(token)).resolves.toBe('found');
    expect(token).toHaveBeenCalledExactlyOnceWith();
  });

  it('asks once for a new token when the app refuses the first', async () => {
    protect('t2');
    const token = tokens('t1', 't2');

    await expect(run(token)).resolves.toBe('found');
    expect(token.mock.calls).toEqual([[], ['t1']]);
    expect(sentCalls()).toHaveLength(1);
  });

  // The library awaits it while connecting, and fails when it is refused.
  it('asks for a new token when only notifications/initialized is refused', async () => {
    protect('t2', 'notifications/initialized');
    const token = tokens('t1', 't2');

    await expect(run(token)).resolves.toBe('found');
    expect(token.mock.calls).toEqual([[], ['t1']]);
    expect(sentCalls()).toHaveLength(1);
  });

  it('is not misled by background requests that are refused', async () => {
    // A GET for events and the DELETE of the session get 401, the call fails.
    const url = await listen((req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(401).end();
        return;
      }
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { id, method } = JSON.parse(body) as {
          id?: number;
          method: string;
        };
        if (id === undefined) res.writeHead(202).end();
        else if (method === 'initialize') {
          res.setHeader('mcp-session-id', 's1');
          const serverInfo = { name: 'rpc', version: '1.0.0' };
          const capabilities = { tools: {} };
          const protocolVersion = '2025-06-18';
          reply(res, {
            id,
            result: { protocolVersion, capabilities, serverInfo },
          });
        } else if (method === 'tools/call') {
          setTimeout(() => res.writeHead(503).end(), 100);
        } else {
          const error = { code: -32601, message: 'Method not found' };
          reply(res, { id, error });
        }
      });
    });

    await expect(
      service().callTool(
        { url, token: tokens('t1', 't2') },
        'search',
        {},
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'UNREACHABLE', sent: true });
  });

  it('gives NEEDS_AUTH when the new token is refused too', async () => {
    protect('other');
    const token = tokens('t1', 't2');

    await expect(run(token)).rejects.toMatchObject({
      code: 'NEEDS_AUTH',
      sent: false,
    });
    expect(token).toHaveBeenCalledTimes(2);
    await expect(
      service().listTools({ url: fake.url, token }),
    ).rejects.toMatchObject({ code: 'NEEDS_AUTH', sent: false });
  });

  it('does not send a tools/call again that was refused itself', async () => {
    protect('t2', 'tools/call');
    const token = tokens('t1', 't2');

    await expect(run(token)).rejects.toMatchObject({
      code: 'NEEDS_AUTH',
      sent: true,
    });
    expect(token).toHaveBeenCalledTimes(1);
    expect(sentCalls()).toHaveLength(1);
  });

  it('passes on why there is no token', async () => {
    const error = new PluginCallError('UNREACHABLE', 'x');

    await expect(run(() => Promise.reject(error))).rejects.toBe(error);
    protect('t2');
    await expect(
      run((rejected) =>
        rejected ? Promise.reject(error) : Promise.resolve('t1'),
      ),
    ).rejects.toBe(error);
  });

  it('gives TIMEOUT when the token does not come in time', async () => {
    await expect(
      impatient().listTools({ url: fake.url, token: never }),
    ).rejects.toMatchObject({ code: 'TIMEOUT', sent: false });
  });

  it('stops waiting for the token when the caller does', async () => {
    const reason = new Error('stopped');
    const controller = new AbortController();
    const running = service().callTool(
      { url: fake.url, token: never },
      'search',
      {},
      controller.signal,
    );
    controller.abort(reason);

    await expect(running).rejects.toBe(reason);
  });
});

describe('PluginCallError.sent', () => {
  it('is false while tools/call has not left', async () => {
    const down = await listen((_, res) => {
      res.writeHead(503).end();
    });

    await expect(callRpc(down)).rejects.toMatchObject({
      code: 'UNREACHABLE',
      sent: false,
    });
    const silent = await listen(() => {});
    await expect(
      impatient().callTool(
        { url: silent },
        'search',
        {},
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'TIMEOUT', sent: false });
  });

  it('is true for every failure after it left', async () => {
    fake.setTools([
      tool('slow', never),
      tool('fail', () => ({ isError: true, text: 'no' })),
    ]);

    await expect(call('slow', impatient())).rejects.toMatchObject({
      code: 'TIMEOUT',
      sent: true,
    });
    await expect(call('fail')).rejects.toMatchObject({
      code: 'APP_ERROR',
      sent: true,
    });
    const url = await listenRpc((res) => res.destroy(), { stateless: true });
    await expect(callRpc(url)).rejects.toMatchObject({
      code: 'UNREACHABLE',
      sent: true,
    });
  });
});
