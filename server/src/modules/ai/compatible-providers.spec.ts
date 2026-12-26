import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamText } from 'ai';
import type { LanguageModel } from 'ai';
import { createGroq, createVaaya } from './compatible-providers.js';
import { mapProviderError } from './provider-errors.js';

const refuse = (status: number, body: object) => {
  const fetchFn = vi.fn<typeof fetch>(async () =>
    Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
};

async function ask(model: LanguageModel): Promise<unknown> {
  let error: unknown;
  await streamText({
    model,
    prompt: 'Chào',
    maxRetries: 0,
    onError: (event) => {
      error = event.error;
    },
  }).consumeStream();
  return error;
}

describe('the OpenAI-compatible providers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [createGroq, 'qwen/qwen3.8-27b', 'https://api.groq.com/openai/v1', 'none'],
    [
      createGroq,
      'openai/gpt-oss-120b',
      'https://api.groq.com/openai/v1',
      'low',
    ],
    [
      createVaaya,
      'openai/gpt-oss-120b:free',
      'https://vaaya.ai/api/llm/v1',
      undefined,
    ],
  ])('%o asks for %s', async (create, id, url, effort) => {
    const fetchFn = refuse(500, {});
    await ask(create('key')(id));

    const [asked, init] = fetchFn.mock.calls[0];
    expect(asked).toBe(`${url}/chat/completions`);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer key');
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: id,
      stream_options: { include_usage: true },
    });
    expect(body.reasoning_effort).toBe(effort);
  });

  it('a request over the tokens per minute of Groq (413) counts as rate-limited', async () => {
    refuse(413, {
      error: { message: 'Request too large', code: 'rate_limit_exceeded' },
    });
    const error = await ask(createGroq('key')('openai/gpt-oss-120b'));
    expect(mapProviderError(error)).toBe('PROVIDER_RATE_LIMITED');
  });
});
