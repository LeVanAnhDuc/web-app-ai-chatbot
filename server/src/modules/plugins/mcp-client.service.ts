import { createMCPClient, MCPClientError } from '@ai-sdk/mcp';
import type { MCPClient } from '@ai-sdk/mcp';
import { Inject, Injectable } from '@nestjs/common';
import type { JSONSchema7 } from 'ai';
import { isGuardedFetchError } from 'guarded-fetch';
import {
  cut,
  cutWithNote,
  storable,
  storableJson,
} from '../../common/text/storable.js';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { createOutboundFetch } from './outbound-fetch.js';

const RESULT_MAX = 16_000;
const APP_ERROR_MAX = 500;
const LIST_PAGES_MAX = 10;
/** How the transport of the library starts the messages it writes itself. */
const TRANSPORT_ERROR = 'MCP HTTP Transport Error';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: JSONSchema7;
  /** The app claims the tool only reads. Shown as that, and never a right. */
  readOnly?: true;
}

/** Where an app is, and how to log in to it. */
export interface McpTarget {
  url: string;
  /** The access token; `rejected` is the one the app just refused. */
  token?: (rejected?: string) => Promise<string>;
  /** Without a token: a 401 is NEEDS_AUTH, not a server that is no app. */
  mayNeedLogin?: true;
  headers?: Record<string, string>;
  /** Characters of a result that are kept, RESULT_MAX by default. */
  resultMax?: number;
}

/** What an app offers; `isCut` when it had more pages than are read. */
export interface ToolList {
  tools: ToolDefinition[];
  isCut: boolean;
}

/** The message never holds the address of the app, so it is safe to show. */
export class PluginCallError extends Error {
  override readonly name = 'PluginCallError';

  constructor(
    /** APP_ERROR is what the app itself reported; UNREADABLE tells nothing. */
    readonly code:
      | 'UNREACHABLE'
      | 'TIMEOUT'
      | 'NOT_MCP'
      | 'APP_ERROR'
      | 'UNREADABLE'
      | 'NEEDS_AUTH',
    message: string,
    /** The `tools/call` had left, so the app may have done what it asks. */
    readonly sent = false,
  ) {
    super(message);
  }
}

type CallResult = Awaited<ReturnType<MCPClient['callTool']>>;

/**
 * Every call opens its own connection. A `tools/call` is never retried; an app that
 * refuses the token before that gets one more connection with a new token.
 */
@Injectable()
export class McpClientService {
  /** For one whole call, connecting included. */
  readonly timeoutMs: number = 30_000;
  private readonly fetch: typeof fetch;

  constructor(@Inject(ENV) env: Env) {
    const outbound = createOutboundFetch({
      allowLoopback: env.NODE_ENV === 'test',
    });
    // Closing a session sends a request with no signal of its own.
    this.fetch = (input, init) => {
      const signals = [AbortSignal.timeout(this.timeoutMs)];
      if (init?.signal) signals.push(init.signal);
      return outbound(input, { ...init, signal: AbortSignal.any(signals) });
    };
  }

  /** All pages as one, as far as LIST_PAGES_MAX. */
  listTools(target: McpTarget): Promise<ToolList> {
    return this.withClient(target, undefined, async (client, signal) => {
      const listed: ToolDefinition[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < LIST_PAGES_MAX; page++) {
        const { tools, nextCursor } = await client.listTools({
          ...(cursor ? { params: { cursor } } : {}),
          options: { signal },
        });
        for (const tool of tools) {
          listed.push({
            name: tool.name,
            description: storable(tool.description ?? ''),
            inputSchema: storableJson(tool.inputSchema) as JSONSchema7,
            ...(tool.annotations?.readOnlyHint ? { readOnly: true } : {}),
          });
        }
        // An empty one is none.
        cursor = nextCursor || undefined;
        if (!cursor) break;
      }
      return { tools: listed, isCut: cursor !== undefined };
    });
  }

  /**
   * Rejects with the reason of `signal` when that stops it. `onSent` is called right
   * before the `tools/call` leaves: from then on the app may have done it.
   */
  callTool(
    target: McpTarget,
    name: string,
    args: unknown,
    signal: AbortSignal,
    onSent?: () => void,
  ): Promise<string> {
    const use = async (client: MCPClient, callSignal: AbortSignal) => {
      const result = await client.callTool({
        name,
        arguments: args as Record<string, unknown>,
        options: { signal: callSignal },
      });
      const text = readText(result);
      if (result.isError) {
        throw new PluginCallError('APP_ERROR', cut(text, APP_ERROR_MAX));
      }
      return cutWithNote(text, target.resultMax ?? RESULT_MAX);
    };
    return this.withClient(target, signal, use, onSent);
  }

  private async withClient<T>(
    target: McpTarget,
    caller: AbortSignal | undefined,
    use: (client: MCPClient, signal: AbortSignal) => Promise<T>,
    onSent?: () => void,
  ): Promise<T> {
    const deadline = AbortSignal.timeout(this.timeoutMs);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    const once = callingOnce(this.fetch, onSent);

    /** What went wrong, for the caller; `expected` reads an error of the library. */
    const failure = (
      error: unknown,
      expected?: (error: unknown) => PluginCallError,
    ): unknown => {
      caller?.throwIfAborted();
      // The library wraps what its fetch throws.
      if (once.refused) return once.refused;
      if (error instanceof PluginCallError) return error;
      if (deadline.aborted) {
        return new PluginCallError('TIMEOUT', 'the app did not answer in time');
      }
      return expected ? expected(error) : error;
    };

    const connect = async (token: string | undefined): Promise<T> => {
      let client: MCPClient | undefined;
      try {
        signal.throwIfAborted();
        client = await createMCPClient({
          transport: {
            type: 'http',
            url: target.url,
            fetch: once.fetch,
            headers: token
              ? { ...target.headers, Authorization: `Bearer ${token}` }
              : target.headers,
          },
          initializationOptions: { signal },
          maxRetries: 0,
          // Errors also reject the call. These may quote the app: never logged.
          onUncaughtError: () => {},
        });
        return await use(client, signal);
      } catch (error) {
        const known = failure(error, (raw) =>
          (token || target.mayNeedLogin) && once.unauthorized
            ? new PluginCallError(
                'NEEDS_AUTH',
                'the user has to log in to the app again',
              )
            : classify(raw, client !== undefined),
        ) as PluginCallError;
        throw new PluginCallError(known.code, known.message, once.sent);
      } finally {
        // Not awaited: the answer does not wait for the app to end the session.
        client?.close().catch(() => {});
      }
    };

    /** The token may be in the middle of a refresh that others wait for too. */
    const tokenFor = async (rejected?: string): Promise<string | undefined> => {
      if (!target.token) return undefined;
      try {
        signal.throwIfAborted();
        const token = rejected ? target.token(rejected) : target.token();
        return await unlessAborted(token, signal);
      } catch (error) {
        throw failure(error);
      }
    };

    const token = await tokenFor();
    try {
      return await connect(token);
    } catch (error) {
      const refused =
        token !== undefined &&
        error instanceof PluginCallError &&
        error.code === 'NEEDS_AUTH' &&
        !error.sent;
      if (!refused) throw error;
    }
    return connect(await tokenFor(token));
  }
}

/** Rejects with the reason of the signal; the work itself goes on. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason as Error);
    signal.addEventListener('abort', stop, { once: true });
    void work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * A fetch that lets one `tools/call` leave. `maxRetries` does not cover the
 * client sending it again, up to 10 times, when a stateless app answers
 * `input_required`, and a repeated call may repeat what it does.
 */
function callingOnce(send: typeof fetch, onSent?: () => void) {
  const once: {
    fetch: typeof fetch;
    refused?: PluginCallError;
    sent: boolean;
    /** The answer to the last message of `awaitedIn` was a 401. */
    unauthorized: boolean;
  } = {
    sent: false,
    unauthorized: false,
    fetch: async (input, init) => {
      const message = awaitedIn(init?.body);
      if (!message) return send(input, init);
      if (message.method === 'tools/call') {
        if (once.sent) {
          once.refused = new PluginCallError(
            'UNREADABLE',
            'the app asked for the call to be sent again',
          );
          throw once.refused;
        }
        once.sent = true;
        onSent?.();
      }
      once.unauthorized = false;
      const response = await send(input, init);
      once.unauthorized = response.status === 401;
      return response;
    },
  };
  return once;
}

/**
 * The message in a body when the library waits for its answer, one after the other:
 * a request, or the notification that ends the handshake. Undefined for the rest,
 * which runs beside them.
 */
function awaitedIn(body: unknown): { method: string } | undefined {
  if (typeof body !== 'string') return undefined;
  const message = JSON.parse(body) as { id?: unknown; method?: string };
  const { id, method } = message;
  if (method === undefined) return undefined;
  return id !== undefined || method === 'notifications/initialized'
    ? { method }
    : undefined;
}

function classify(error: unknown, connected: boolean): PluginCallError {
  const unreachable = new PluginCallError(
    'UNREACHABLE',
    'the app could not be reached',
  );
  if (MCPClientError.isInstance(error)) {
    // A JSON-RPC error from an app that completed the handshake, whatever the
    // HTTP status. The transport reports a lost answer the same way.
    if (
      connected &&
      error.code !== undefined &&
      !error.message.startsWith(TRANSPORT_ERROR)
    ) {
      return new PluginCallError(
        'APP_ERROR',
        cut(error.message, APP_ERROR_MAX),
      );
    }
    const status = error.statusCode ?? 0;
    if (status >= 500 || status === 429 || error.cause instanceof TypeError) {
      return unreachable;
    }
  } else if (error instanceof TypeError || isGuardedFetchError(error)) {
    return unreachable;
  }
  return connected
    ? new PluginCallError('UNREADABLE', 'the answer of the app was unreadable')
    : new PluginCallError('NOT_MCP', 'the address is not an MCP server');
}

/** Only text reaches the model; anything else leaves a note. */
function readText(result: CallResult): string {
  const parts = 'content' in result ? result.content : [];
  return (parts as { type: string; text?: string }[])
    .map((part) => {
      if (part.type === 'text') return part.text;
      return part.type === 'image' ? '[image omitted]' : '[file omitted]';
    })
    .join('\n');
}
