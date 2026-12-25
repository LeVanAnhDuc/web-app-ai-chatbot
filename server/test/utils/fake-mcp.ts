import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

type FakeResult =
  | string
  | { isError: true; text: string }
  /** Raw content parts, for images and other non-text answers. */
  | { content: Record<string, unknown>[] };

export interface FakeTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  run(args: unknown): FakeResult | Promise<FakeResult>;
}

interface RpcRequest {
  id?: number | string;
  method: string;
  params?: {
    protocolVersion?: string;
    name?: string;
    arguments?: unknown;
    cursor?: string;
  };
}

/** Makes the app ask for a login. */
export interface FakeProtection {
  /** The origin its metadata names as the place to log in; null: it has none. */
  authServer: string | null;
  /** The address the app is known by, when that is not the one on this machine. */
  url?: string;
  accepts(token: string | undefined, method: string): boolean;
}

/** A minimal streamable HTTP MCP server on this machine, answering in JSON. */
export async function startFakeMcp(initial: FakeTool[] = []): Promise<{
  url: string;
  calls: { name: string; args: unknown }[];
  /** The method of every request, refused ones included. */
  methods: string[];
  setTools(t: FakeTool[]): void;
  /** Tools in one answer to `tools/list`; all of them at first. */
  setPageSize(size: number): void;
  protect(p: FakeProtection | null): void;
  close(): Promise<void>;
}> {
  let tools = initial;
  let pageSize = Infinity;
  let protection: FakeProtection | null = null;
  const calls: { name: string; args: unknown }[] = [];
  const methods: string[] = [];

  async function answer(request: RpcRequest): Promise<object> {
    const { method, params } = request;
    if (method === 'initialize') {
      return {
        result: {
          protocolVersion: params?.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'fake', version: '1.0.0' },
        },
      };
    }
    if (method === 'tools/list') {
      const from = Number(params?.cursor ?? 0);
      const to = from + pageSize;
      return {
        result: {
          tools: tools
            .slice(from, to)
            .map(({ name, description, inputSchema, annotations }) => ({
              name,
              description,
              inputSchema,
              annotations,
            })),
          ...(to < tools.length ? { nextCursor: String(to) } : {}),
        },
      };
    }
    if (method === 'tools/call') {
      calls.push({ name: params?.name ?? '', args: params?.arguments });
      const tool = tools.find((t) => t.name === params?.name);
      if (!tool) {
        return { error: { code: -32602, message: 'Unknown tool' } };
      }
      const result = await tool.run(params?.arguments);
      if (typeof result === 'string') {
        return { result: { content: [{ type: 'text', text: result }] } };
      }
      if ('content' in result) return { result };
      return {
        result: {
          isError: true,
          content: [{ type: 'text', text: result.text }],
        },
      };
    }
    return { error: { code: -32601, message: 'Method not found' } };
  }

  async function handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const origin = `http://${req.headers.host}`;
    const metadata = '/.well-known/oauth-protected-resource/mcp';
    if (protection?.authServer && req.url?.split('?')[0] === metadata) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          resource: protection.url ?? `${origin}/mcp`,
          authorization_servers: [protection.authServer],
        }),
      );
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk as string;
    const request = JSON.parse(body) as RpcRequest;
    methods.push(request.method);
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    if (protection && !protection.accepts(token, request.method)) {
      const challenge = `Bearer resource_metadata="${origin}${metadata}"`;
      res
        .writeHead(401, { 'www-authenticate': challenge })
        .end('{"error":"invalid_token"}');
      return;
    }
    if (request.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: request.id,
        ...(await answer(request)),
      }),
    );
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => res.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
    calls,
    methods,
    setTools(next) {
      tools = next;
    },
    setPageSize(size) {
      pageSize = size;
    },
    protect(next) {
      protection = next;
    },
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
