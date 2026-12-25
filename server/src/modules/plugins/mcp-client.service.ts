import { createMCPClient, MCPClientError } from '@ai-sdk/mcp';
import type { MCPClient } from '@ai-sdk/mcp';
import { Inject, Injectable } from '@nestjs/common';
import type { JSONSchema7 } from 'ai';
import { isGuardedFetchError } from 'guarded-fetch';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { createOutboundFetch } from './outbound-fetch.js';

const RESULT_MAX = 16_000;
const APP_ERROR_MAX = 500;
const CUT_NOTE = '[cut: the result was longer]';
/** How the transport of the library starts the messages it writes itself. */
const TRANSPORT_ERROR = 'MCP HTTP Transport Error';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: JSONSchema7;
}

/** The message never holds the address of the app, so it is safe to show. */
export class PluginCallError extends Error {
  override readonly name = 'PluginCallError';

  constructor(
    readonly code: 'UNREACHABLE' | 'TIMEOUT' | 'NOT_MCP' | 'APP_ERROR',
    message: string,
  ) {
    super(message);
  }
}

type CallResult = Awaited<ReturnType<MCPClient['callTool']>>;

/** Every call opens its own connection and nothing is ever retried. */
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

  listTools(url: string): Promise<ToolDefinition[]> {
    return this.withClient(url, undefined, async (client, signal) => {
      const { tools } = await client.listTools({ options: { signal } });
      return tools.map((tool) => ({
        name: tool.name,
        description: clean(tool.description ?? ''),
        inputSchema: cleanAll(tool.inputSchema) as JSONSchema7,
      }));
    });
  }

  callTool(
    url: string,
    name: string,
    args: unknown,
    signal: AbortSignal,
  ): Promise<string> {
    return this.withClient(url, signal, async (client, callSignal) => {
      const result = await client.callTool({
        name,
        arguments: args as Record<string, unknown>,
        options: { signal: callSignal },
      });
      const text = readText(result);
      if (result.isError) {
        throw new PluginCallError('APP_ERROR', cut(text, APP_ERROR_MAX));
      }
      if (text.length <= RESULT_MAX) return clean(text);
      const note = `\n${CUT_NOTE}`;
      return cut(text, RESULT_MAX - note.length) + note;
    });
  }

  private async withClient<T>(
    url: string,
    caller: AbortSignal | undefined,
    use: (client: MCPClient, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const deadline = AbortSignal.timeout(this.timeoutMs);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    let client: MCPClient | undefined;
    const once = callingOnce(this.fetch);
    try {
      signal.throwIfAborted();
      client = await createMCPClient({
        transport: { type: 'http', url, fetch: once.fetch },
        initializationOptions: { signal },
        maxRetries: 0,
        // Errors also reject the call. These may quote the app: never logged.
        onUncaughtError: () => {},
      });
      return await use(client, signal);
    } catch (error) {
      caller?.throwIfAborted();
      // The library wraps what its fetch throws.
      if (once.refused) throw once.refused;
      if (error instanceof PluginCallError) throw error;
      if (deadline.aborted) {
        throw new PluginCallError('TIMEOUT', 'the app did not answer in time');
      }
      throw classify(error, client !== undefined);
    } finally {
      // Not awaited: the answer does not wait for the app to end the session.
      client?.close().catch(() => {});
    }
  }
}

/**
 * A fetch that lets one `tools/call` leave. `maxRetries` does not cover the
 * client sending it again, up to 10 times, when a stateless app answers
 * `input_required`, and a repeated call may repeat what it does.
 */
function callingOnce(send: typeof fetch) {
  let sent = false;
  const once: { fetch: typeof fetch; refused?: PluginCallError } = {
    fetch: async (input, init) => {
      if (isToolCall(init?.body)) {
        if (sent) {
          once.refused = new PluginCallError(
            'APP_ERROR',
            'the app asked for the call to be sent again',
          );
          throw once.refused;
        }
        sent = true;
      }
      return send(input, init);
    },
  };
  return once;
}

function isToolCall(body: unknown): boolean {
  if (typeof body !== 'string') return false;
  return (JSON.parse(body) as { method?: string }).method === 'tools/call';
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
    ? new PluginCallError('APP_ERROR', 'the answer of the app was unreadable')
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

/** PostgreSQL and the providers refuse U+0000 and half of a surrogate pair. */
function clean(text: string): string {
  return text.replace(/\p{Surrogate}/gu, '').replaceAll('\u0000', '');
}

/** `clean` for every key and string of a JSON value. */
function cleanAll(value: unknown): unknown {
  if (typeof value === 'string') return clean(value);
  if (Array.isArray(value)) return value.map(cleanAll);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [clean(key), cleanAll(item)]),
  );
}

/** Cleans, cuts, then cleans again in case the cut split a pair. */
function cut(text: string, max: number): string {
  return clean(clean(text).slice(0, max));
}
