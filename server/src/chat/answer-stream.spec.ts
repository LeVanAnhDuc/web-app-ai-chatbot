import { Logger } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { CLIENT_STOP, DEFAULT_TIMEOUTS, runAnswer } from './answer-stream.js';
import type { Part } from './answer-stream.js';

type Chunk =
  Awaited<
    ReturnType<MockLanguageModelV4['doStream']>
  >['stream'] extends ReadableStream<infer C>
    ? C
    : never;

const TEXT: Chunk[] = [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: 'abcd' },
];
const finishWith = (input?: number, output?: number): Chunk => ({
  type: 'finish',
  finishReason: { unified: 'stop', raw: undefined },
  usage: {
    inputTokens: {
      total: input,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: output, text: undefined, reasoning: undefined },
  },
});
const error = (statusCode: number): Chunk => ({
  type: 'error',
  error: new APICallError({
    message: 'x',
    url: 'https://provider.example/v1',
    requestBodyValues: {},
    statusCode,
  }),
});

const modelOf = (chunks: Chunk[]) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks,
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });

const run = (
  model: MockLanguageModelV4,
  abort = new AbortController(),
  { emit = (_part: Part) => {}, timeouts = DEFAULT_TIMEOUTS } = {},
) =>
  runAnswer(
    {
      modelId: 'm',
      model,
      // 5 + 3 + 2 code points: an input of ceil(10 / 3) = 4 tokens.
      instructions: '12345',
      messages: [
        { role: 'user', content: 'abc' },
        { role: 'assistant', content: [{ type: 'text', text: '👍👍' }] },
      ],
    },
    {
      abort,
      timeouts,
      emit,
      logger: { warn: vi.fn() } as unknown as Logger,
    },
  );

describe('the last part of runAnswer', () => {
  /** Streams text, then does what `end` says; by default nothing more. */
  const cut = (
    end: (c: ReadableStreamDefaultController<Chunk>) => void = () => {},
  ) =>
    new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream<Chunk>({
          start(controller) {
            for (const chunk of TEXT) controller.enqueue(chunk);
            end(controller);
          },
        }),
      }),
    });
  const refusing = new MockLanguageModelV4({
    doStream: async () => {
      throw new Error('x');
    },
  });

  it.each([
    ['a finish', modelOf([...TEXT, finishWith(1, 1)]), 'complete', 'finish'],
    ['an error part', modelOf([...TEXT, error(500)]), 'error', 'error'],
    ['a broken stream', cut((c) => c.error(new Error('x'))), 'error', 'error'],
    ['a refused call', refusing, 'error', 'error'],
    ['a timeout', cut(), 'error', 'error'],
  ])(
    'hands back %s instead of emitting it',
    async (_name, model, status, type) => {
      const emitted: string[] = [];
      const end = await run(model, undefined, {
        emit: (part) => emitted.push(part.type),
        timeouts: { firstTextMs: 5000, totalMs: 200 },
      });
      expect(end.status).toBe(status);
      expect(end.last?.type).toBe(type);
      expect(emitted).not.toContain('finish');
      expect(emitted).not.toContain('error');
    },
  );

  it('has none for a stop', async () => {
    const abort = new AbortController();
    const end = await run(cut(), abort, {
      emit: (part) => {
        if (part.type === 'text-delta') abort.abort(CLIENT_STOP);
      },
    });
    expect(end.status).toBe('stopped');
    expect(end.last).toBeUndefined();
  });
});

describe('usage of runAnswer', () => {
  it.each([
    ['no count', undefined, undefined, 4, 2],
    ['a NaN count', 7, Number.NaN, 7, 2],
    ['a negative count', -1, 9, 4, 9],
    ['a fraction', 7, 1.5, 7, 2],
    ['a missing input', undefined, 9, 4, 9],
    ['zeros', 0, 0, 0, 0],
  ])(
    'fills in %s of a complete answer',
    async (_name, input, output, inputTokens, outputTokens) => {
      const { status, usage } = await run(
        modelOf([
          ...TEXT,
          { type: 'text-end', id: 't1' },
          finishWith(input, output),
        ]),
      );
      expect(status).toBe('complete');
      expect(usage).toEqual({
        inputTokens,
        outputTokens,
        charged: true,
        requested: true,
      });
    },
  );

  it('counts a 429 that comes after text like any other failure', async () => {
    const { errorCode, usage } = await run(modelOf([...TEXT, error(429)]));
    expect(errorCode).toBe('PROVIDER_RATE_LIMITED');
    expect(usage).toEqual({
      inputTokens: 4,
      outputTokens: 2,
      charged: true,
      requested: true,
    });
  });

  it('counts nothing for a 429 inside the stream without text', async () => {
    const { usage } = await run(modelOf([error(429)]));
    expect(usage).toMatchObject({ charged: false, requested: false });
  });

  it('neither calls the provider nor counts when the client was gone before', async () => {
    const abort = new AbortController();
    abort.abort(CLIENT_STOP);
    const model = modelOf([...TEXT, finishWith(1, 1)]);
    const end = await run(model, abort);
    await new Promise((r) => setTimeout(r, 20));
    expect(model.doStreamCalls).toHaveLength(0);
    expect(end).toEqual({
      text: '',
      status: 'stopped',
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        charged: false,
        requested: false,
      },
    });
  });
});
