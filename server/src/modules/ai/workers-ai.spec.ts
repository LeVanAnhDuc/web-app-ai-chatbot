import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamText } from 'ai';
import { mapProviderError } from './provider-errors.js';
import { createWorkersAi } from './workers-ai.js';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const workersAi = createWorkersAi({ accountId: 'acc', apiToken: 'tok' });

function answerWith(response: () => Response) {
  const fetchFn = vi.fn<typeof fetch>(async () => response());
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const sse = (...chunks: unknown[]) =>
  new Response(
    [...chunks.map((c) => JSON.stringify(c)), '[DONE]']
      .map((data) => `data: ${data}\n\n`)
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  );

const chunk = (delta: object, finish_reason: string | null = null) => ({
  id: 'c1',
  created: 1,
  model: MODEL,
  choices: [{ index: 0, delta, finish_reason }],
});

describe('createWorkersAi', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('streams text and reports the tokens of the provider', async () => {
    const fetchFn = answerWith(() =>
      sse(
        chunk({ role: 'assistant', content: 'Xin ' }),
        chunk({ content: 'chào' }),
        {
          ...chunk({}, 'stop'),
          usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
        },
      ),
    );

    const result = streamText({ model: workersAi(MODEL), prompt: 'Chào' });

    expect(await result.text).toBe('Xin chào');
    expect(await result.usage).toMatchObject({
      inputTokens: 11,
      outputTokens: 3,
    });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions',
    );
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer tok');
    expect(JSON.parse(init?.body as string)).toMatchObject({
      model: MODEL,
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 8192,
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it.each([
    [429, 3036, 'PROVIDER_RATE_LIMITED'],
    [429, 3040, 'PROVIDER_RATE_LIMITED'],
    [401, 10000, 'PROVIDER_UNAVAILABLE'],
    [410, 5028, 'PROVIDER_UNAVAILABLE'],
  ])('maps HTTP %i with code %i to %s', async (status, code, expected) => {
    answerWith(() =>
      Response.json(
        { success: false, errors: [{ code, message: 'no' }] },
        { status },
      ),
    );
    let error: unknown;
    const result = streamText({
      model: workersAi(MODEL),
      prompt: 'Chào',
      maxRetries: 0,
      onError: (event) => {
        error = event.error;
      },
    });
    await result.consumeStream();

    expect(mapProviderError(error)).toBe(expected);
  });
});
