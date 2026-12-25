import type { UsageToday } from '@ai-chatbot/shared';
import type { DynamicToolUIPart } from 'ai';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * `fetch` for a chat under test that answers today's usage by itself, so the mock only sees
 * the requests a test is about.
 */
export function withUsage(
  fetchMock: Fetch,
  usage: () => Response | Promise<Response> = () =>
    new Response(
      JSON.stringify({ resetsAt: '2099-01-01T00:00:00.000Z', models: [] } satisfies UsageToday),
    ),
): Fetch {
  return async (url, init) =>
    String(url).endsWith('/usage/today') ? usage() : fetchMock(url, init);
}

/** One use of an app inside an answer, as the server streams and stores it. */
export const toolPart = (over: object = {}): DynamicToolUIPart =>
  ({
    type: 'dynamic-tool',
    toolName: 'i-deepwiki__ask',
    toolCallId: 'call-1',
    toolMetadata: {
      pluginId: 'i-deepwiki',
      plugin: 'DeepWiki',
      label: 'Hỏi về repo',
      access: 'read',
    },
    state: 'output-available',
    input: { repoName: 'vercel/ai' },
    output: 'Câu trả lời của repo',
    ...over,
  }) as DynamicToolUIPart;

/** A call that changes something in an app. */
export const writePart = (over: object = {}, info: object = {}): DynamicToolUIPart =>
  toolPart({
    toolName: 'i-notion__create',
    toolCallId: 'w1',
    toolMetadata: {
      pluginId: 'i-notion',
      plugin: 'Notion',
      label: 'Tạo trang',
      access: 'write',
      ...info,
    },
    input: { title: 'Kế hoạch', parent: 'Công việc' },
    output: 'Đã tạo trang',
    ...over,
  });

/** The same call while it waits for the user. */
export const waitingPart = (over: object = {}, info: object = {}): DynamicToolUIPart =>
  writePart(
    { state: 'input-available', output: undefined, ...over },
    { outcome: 'waiting', ...info },
  );

/** The chunk with which the server brings the browser to the state of a call. */
export function toolChunk(part: DynamicToolUIPart): object {
  const { toolCallId, toolName, toolMetadata, input, state } = part;
  if (state === 'output-available') {
    return {
      type: 'tool-output-available',
      toolCallId,
      output: part.output,
      dynamic: true,
      toolMetadata,
    };
  }
  if (state === 'output-error') {
    return {
      type: 'tool-output-error',
      toolCallId,
      errorText: part.errorText,
      dynamic: true,
      toolMetadata,
    };
  }
  return { type: 'tool-input-available', toolCallId, toolName, input, dynamic: true, toolMetadata };
}

/** A chat stream a test writes piece by piece; `end` closes it, `lose` breaks the connection. */
export function openStream() {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const encode = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (out = c) });
  return {
    response: new Response(body, {
      headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
    }),
    write: (...chunks: object[]) => {
      for (const c of chunks) out.enqueue(encode.encode(`data: ${JSON.stringify(c)}\n\n`));
    },
    end: () => out.close(),
    lose: () => out.error(new TypeError('network error')),
  };
}
