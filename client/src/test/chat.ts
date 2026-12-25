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
