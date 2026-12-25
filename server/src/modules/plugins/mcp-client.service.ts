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
        inputSchema: tool.inputSchema as JSONSchema7,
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
    try {
      signal.throwIfAborted();
      client = await createMCPClient({
        transport: { type: 'http', url, fetch: this.fetch },
        initializationOptions: { signal },
        maxRetries: 0,
        // Errors also reject the call. These may quote the app: never logged.
        onUncaughtError: () => {},
      });
      return await use(client, signal);
    } catch (error) {
      caller?.throwIfAborted();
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

function classify(error: unknown, connected: boolean): PluginCallError {
  const unreachable = new PluginCallError(
    'UNREACHABLE',
    'the app could not be reached',
  );
  if (MCPClientError.isInstance(error)) {
    const status = error.statusCode ?? 0;
    if (status >= 500 || status === 429 || error.cause instanceof TypeError) {
      return unreachable;
    }
    // A JSON-RPC error from an app that already completed the handshake.
    if (connected && error.code !== undefined) {
      return new PluginCallError(
        'APP_ERROR',
        cut(error.message, APP_ERROR_MAX),
      );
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

/** Cleans, cuts, then cleans again in case the cut split a pair. */
function cut(text: string, max: number): string {
  return clean(clean(text).slice(0, max));
}
