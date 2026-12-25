import type { UsageToday } from '@ai-chatbot/shared';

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
