import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { Logger } from '@nestjs/common';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import {
  APICallError,
  dynamicTool,
  jsonSchema,
  readUIMessageStream,
  simulateReadableStream,
  streamText,
  toUIMessageStream,
} from 'ai';
import type { ToolSet, UIMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { MODELS } from '../ai/models.config.js';
import { ToolFailure } from '../plugins/plugin-tools.service.js';
import type { AnswerPart } from './answer-parts.js';
import { CLIENT_STOP, DEFAULT_TIMEOUTS, runAnswer } from './answer-stream.js';
import type { ChatTimeouts, ModelCall, Part } from './answer-stream.js';

vi.mock('ai', async (load) => {
  const real = await load<typeof import('ai')>();
  return { ...real, streamText: vi.fn(real.streamText) };
});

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
  model: ModelCall['model'],
  abort = new AbortController(),
  {
    emit = (_part: Part) => {},
    timeouts = {},
    tools,
    resume,
    beforeWrite,
  }: {
    emit?: (part: Part) => void;
    timeouts?: Partial<ChatTimeouts>;
    tools?: ToolSet;
    resume?: AnswerPart[];
    beforeWrite?: (parts: AnswerPart[]) => Promise<void>;
  } = {},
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
      tools,
      resume,
    },
    {
      abort,
      beforeWrite,
      timeouts: { ...DEFAULT_TIMEOUTS, ...timeouts },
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
        requests: 1,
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
      requests: 1,
    });
  });

  it('counts nothing for a 429 inside the stream without text', async () => {
    const { usage } = await run(modelOf([error(429)]));
    expect(usage).toMatchObject({ charged: false, requests: 0 });
  });

  it('neither calls the provider nor counts when the client was gone before', async () => {
    const abort = new AbortController();
    abort.abort(CLIENT_STOP);
    const model = modelOf([...TEXT, finishWith(1, 1)]);
    const end = await run(model, abort);
    await new Promise((r) => setTimeout(r, 20));
    expect(model.doStreamCalls).toHaveLength(0);
    expect(end).toEqual({
      parts: [],
      text: '',
      status: 'stopped',
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        charged: false,
        requests: 0,
      },
    });
  });
});

describe('runAnswer with tools', () => {
  const STEP = { type: 'step-start' };
  const INFO = {
    pluginId: 'p1',
    plugin: 'Wiki',
    label: 'Đọc trang',
    access: 'read',
  };
  const STOPPED = 'Stopped before it finished.';

  const callTool = (
    id: string,
    input = '{"q":"a"}',
    toolName = 'look',
  ): Chunk => ({
    type: 'tool-call',
    toolCallId: id,
    toolName,
    input,
    providerMetadata: { google: { thoughtSignature: `sig-${id}` } },
  });
  const finishTools = (input?: number, output?: number): Chunk => ({
    ...(finishWith(input, output) as Extract<Chunk, { type: 'finish' }>),
    finishReason: { unified: 'tool-calls', raw: undefined },
  });
  const say = (text: string): Chunk[] => [
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
  ];
  const streamOf = (chunks: Chunk[]) =>
    simulateReadableStream({
      chunks,
      initialDelayInMs: null,
      chunkDelayInMs: null,
    });
  /** The answer of each model call in turn; an Error refuses the call. */
  const steps = (...answers: (Chunk[] | Error)[]) => {
    let at = 0;
    return new MockLanguageModelV4({
      doStream: async () => {
        const answer = answers[Math.min(at++, answers.length - 1)]!;
        if (answer instanceof Error) throw answer;
        return { stream: streamOf(answer) };
      },
    });
  };
  /** Says `chunks`, then nothing more and never ends. */
  const hanging = (chunks: Chunk[]) =>
    new ReadableStream<Chunk>({
      start: (c) => chunks.forEach((chunk) => c.enqueue(chunk)),
    });
  const look = (
    execute: (input: unknown, o: { abortSignal?: AbortSignal }) => unknown,
  ): ToolSet => ({
    look: dynamicTool({
      description: 'Looks things up',
      inputSchema: jsonSchema(
        {
          type: 'object',
          properties: { q: { type: 'string' } },
          required: ['q'],
        },
        {
          validate: (value) =>
            typeof (value as { q?: unknown })?.q === 'string'
              ? { success: true, value }
              : { success: false, error: new Error('q is required') },
        },
      ),
      metadata: INFO,
      execute: async (input, o) => execute(input, o),
    }),
  });
  const toolPart = (over: Record<string, unknown> = {}) => ({
    type: 'dynamic-tool',
    toolName: 'look',
    toolCallId: 'c1',
    toolMetadata: INFO,
    state: 'output-available',
    input: { q: 'a' },
    output: 'found',
    callProviderMetadata: { google: { thoughtSignature: 'sig-c1' } },
    ...over,
  });
  const promptOf = (model: MockLanguageModelV4, call: number) =>
    model.doStreamCalls[call]!.prompt;
  /** The tool results a model call was given, oldest first. */
  const resultsOf = (model: MockLanguageModelV4, call: number) =>
    promptOf(model, call).flatMap((m) =>
      m.role === 'tool'
        ? m.content.flatMap((p) =>
            p.type === 'tool-result' && 'value' in p.output
              ? [p.output.value as string]
              : [],
          )
        : [],
    );

  it('runs a tool and goes on with its result', async () => {
    const model = steps(
      [...say('Để xem.'), callTool('c1'), finishTools(10, 5)],
      [...say('Xong.'), finishWith(20, 7)],
    );
    const emitted: Part[] = [];
    const end = await run(model, undefined, {
      tools: look(() => 'found'),
      emit: (part) => emitted.push(part),
    });
    expect(end).toMatchObject({
      status: 'complete',
      text: 'Để xem.\n\nXong.',
      usage: { inputTokens: 30, outputTokens: 12, charged: true, requests: 2 },
      last: { type: 'finish' },
    });
    expect(end.parts).toEqual([
      STEP,
      { type: 'text', text: 'Để xem.' },
      toolPart(),
      STEP,
      { type: 'text', text: 'Xong.' },
    ]);
    expect(resultsOf(model, 1)).toEqual(['found']);
    // The provider needs its own data back, the browser must never see it.
    expect(JSON.stringify(promptOf(model, 1))).toContain('sig-c1');
    const tool = emitted.filter((p) => p.type.startsWith('tool-'));
    expect(tool).toMatchObject([
      { type: 'tool-call', toolMetadata: INFO, dynamic: true },
      { type: 'tool-result', output: 'found', dynamic: true },
    ]);
    expect(JSON.stringify(tool)).not.toContain('sig-c1');
  });

  it.each([
    [
      'a tool that throws',
      callTool('c1'),
      { errorText: 'Error: the app could not be reached' },
    ],
    [
      'an unknown tool',
      callTool('c1', '{"q":"a"}', 'nope'),
      { toolName: 'nope', errorText: expect.stringContaining('nope') },
    ],
    [
      'arguments of the wrong shape',
      callTool('c1', '{"x":1}'),
      { input: { x: 1 }, errorText: expect.stringContaining('look') },
    ],
    [
      'arguments that are no JSON',
      callTool('c1', '{"q'),
      { input: {}, errorText: expect.stringContaining('look') },
    ],
  ])('goes on after %s', async (_name, call, over) => {
    const model = steps(
      [call, finishTools(1, 1)],
      [...say('Không được.'), finishWith(1, 1)],
    );
    const emitted: Part[] = [];
    const end = await run(model, undefined, {
      tools: look(() => {
        throw new Error('the app could not be reached');
      }),
      emit: (part) => emitted.push(part),
    });
    expect(end.status).toBe('complete');
    expect(end.text).toBe('Không được.');
    const failed = end.parts[1] as { errorText: string };
    expect(failed).toMatchObject({ state: 'output-error', ...over });
    // Model, database and browser hold the same text.
    expect(resultsOf(model, 1)).toEqual([failed.errorText]);
    expect(emitted.find((p) => p.type === 'tool-error')).toMatchObject({
      error: failed.errorText,
    });
  });

  it('answers without tools after 8 steps with them', async () => {
    let n = 0;
    const model = new MockLanguageModelV4({
      doStream: async ({ toolChoice }) => ({
        stream: streamOf(
          toolChoice?.type === 'none'
            ? [...say('Hết.'), finishWith(1, 1)]
            : [callTool(`c${++n}`), finishTools(1, 1)],
        ),
      }),
    });
    const end = await run(model, undefined, { tools: look(() => 'found') });
    expect(model.doStreamCalls.map((c) => c.toolChoice?.type)).toEqual([
      ...Array<string>(8).fill('auto'),
      'none',
    ]);
    // Some providers refuse a history of tool calls without the tools.
    expect(model.doStreamCalls[8]!.tools).toHaveLength(1);
    expect(end).toMatchObject({
      status: 'complete',
      text: 'Hết.',
      usage: { requests: 9 },
    });
  });

  it('sends at most 16 calls of one answer to the apps', async () => {
    const LIMIT =
      'The limit of 16 tool calls in one answer was reached. ' +
      'Answer with what you have.';
    const ids = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => `c${from + i}`);
    const model = steps(
      [...ids(1, 10).map((id) => callTool(id)), finishTools(1, 1)],
      [...ids(11, 10).map((id) => callTool(id)), finishTools(1, 1)],
      [callTool('c21'), finishTools(1, 1)],
      [...say('Xong.'), finishWith(1, 1)],
    );
    const execute = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return 'found';
    });
    const emitted: Part[] = [];
    const end = await run(model, undefined, {
      tools: look(execute),
      emit: (part) => emitted.push(part),
    });
    expect(execute).toHaveBeenCalledTimes(16);
    expect(end).toMatchObject({ status: 'complete', text: 'Xong.' });
    const tools = end.parts.filter((p) => p.type === 'dynamic-tool');
    expect(tools.map((p) => p.toolCallId)).toEqual(ids(1, 21));
    expect(tools.slice(0, 16).map((p) => p.state)).toEqual(
      Array<string>(16).fill('output-available'),
    );
    // Stored, shown and told to the model like any other failure.
    for (const part of tools.slice(16)) {
      expect(part).toMatchObject({
        state: 'output-error',
        errorText: LIMIT,
        toolMetadata: INFO,
      });
    }
    expect(emitted.filter((p) => p.type === 'tool-error')).toHaveLength(5);
    expect(resultsOf(model, 3)).toEqual([
      ...Array<string>(16).fill('found'),
      ...Array<string>(5).fill(LIMIT),
    ]);

    // The next answer starts from nothing.
    await run(steps([callTool('c1'), finishTools(1, 1)], TEXT), undefined, {
      tools: look(execute),
    });
    expect(execute).toHaveBeenCalledTimes(17);
  });

  it('stops while a tool runs', async () => {
    const abort = new AbortController();
    let signal: AbortSignal | undefined;
    const model = steps([callTool('c1'), finishTools(10, 5)], TEXT);
    const end = await run(model, abort, {
      tools: look((_input, o) => {
        signal = o.abortSignal;
        setTimeout(() => abort.abort(CLIENT_STOP), 10);
        // Ignores the signal and answers too late.
        return new Promise((r) => setTimeout(() => r('late'), 60));
      }),
    });
    expect(signal?.aborted).toBe(true);
    expect(end).toMatchObject({
      status: 'stopped',
      text: '',
      usage: { inputTokens: 10, outputTokens: 5, charged: true, requests: 1 },
    });
    expect(end.last).toBeUndefined();
    expect(end.parts).toEqual([
      STEP,
      {
        ...toolPart({ state: 'output-error', errorText: STOPPED }),
        output: undefined,
      },
    ]);
    await new Promise((r) => setTimeout(r, 100));
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('tells the client about a tool that a timeout cut off', async () => {
    const emitted: Part[] = [];
    const end = await run(
      steps([callTool('c1'), finishTools(1, 1)]),
      undefined,
      {
        tools: look(() => new Promise(() => undefined)),
        timeouts: { totalMs: 1, totalWithToolsMs: 100 },
        emit: (part) => emitted.push(part),
      },
    );
    expect(end).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
    expect(emitted.at(-1)).toMatchObject({
      type: 'tool-error',
      toolCallId: 'c1',
      error: STOPPED,
    });
  });

  it.each(['length', 'other'] as const)(
    'does not run a call when the model ended with "%s"',
    async (unified) => {
      const execute = vi.fn();
      const end = await run(
        steps([
          callTool('c1'),
          {
            ...(finishWith(1, 1) as Extract<Chunk, { type: 'finish' }>),
            finishReason: { unified, raw: undefined },
          },
        ]),
        undefined,
        { tools: look(execute) },
      );
      expect(execute).not.toHaveBeenCalled();
      expect(end.parts[1]).toMatchObject({
        state: 'output-error',
        errorText: 'It was not run.',
      });
    },
  );

  it('fails when the ninth call still wants a tool', async () => {
    let n = 0;
    const execute = vi.fn(() => 'found');
    const model = new MockLanguageModelV4({
      doStream: async () => {
        const call = callTool(`c${++n}`);
        return {
          stream: streamOf(
            n === 9
              ? [...say('Hết.'), call, finishTools(1, 1)]
              : [call, finishTools(1, 1)],
          ),
        };
      },
    });
    const end = await run(model, undefined, { tools: look(execute) });
    expect(end).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_UNAVAILABLE',
      text: 'Hết.',
      usage: { requests: 9 },
    });
    expect(execute).toHaveBeenCalledTimes(8);
    const tools = end.parts.filter((p) => p.type === 'dynamic-tool');
    expect(tools.map((p) => p.state)).toEqual(
      Array<string>(8).fill('output-available'),
    );
  });

  describe('the wait for the first text or tool call', () => {
    const timeouts = { firstTextMs: 120 };

    it('does not count a running tool', async () => {
      const end = await run(
        steps(
          [callTool('c1'), finishTools(1, 1)],
          [...say('Xong.'), finishWith(1, 1)],
        ),
        undefined,
        {
          timeouts,
          tools: look(() => new Promise((r) => setTimeout(r, 250, 'found'))),
        },
      );
      expect(end.status).toBe('complete');
    });

    it('starts again with every model call', async () => {
      let n = 0;
      const model = new MockLanguageModelV4({
        doStream: async () => ({
          stream:
            ++n === 1
              ? streamOf([callTool('c1'), finishTools(1, 1)])
              : hanging([]),
        }),
      });
      const end = await run(model, undefined, {
        timeouts,
        tools: look(() => 'found'),
      });
      expect(end).toMatchObject({
        status: 'error',
        errorCode: 'PROVIDER_TIMEOUT',
        // Nothing came of the second call: only the first one costs.
        usage: { inputTokens: 1, outputTokens: 1, charged: true, requests: 2 },
      });
      expect(end.parts[1]).toMatchObject({ state: 'output-available' });
    });
  });

  it('counts a stop in the second step as the first one plus an estimate', async () => {
    let n = 0;
    const abort = new AbortController();
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream:
          ++n === 1
            ? streamOf([callTool('c1'), finishTools(100, 50)])
            : hanging(TEXT),
      }),
    });
    const end = await run(model, abort, {
      tools: look(() => 'found'),
      emit: (part) => {
        if (part.type === 'text-delta') abort.abort(CLIENT_STOP);
      },
    });
    // 10 of the question, 9 of {"q":"a"}, 5 of the result, and of the tool 4 of
    // its name, 15 of its description and 71 of its schema: 114 / 3 = 38.
    expect(end.usage).toEqual({
      inputTokens: 138,
      outputTokens: 52,
      charged: true,
      requests: 2,
    });
  });

  describe('estimates the arguments a model writes', () => {
    const streamed: Chunk[] = [
      { type: 'tool-input-start', id: 'c1', toolName: 'look' },
      { type: 'tool-input-delta', id: 'c1', delta: '{"q":' },
      { type: 'tool-input-delta', id: 'c1', delta: '"a"}' },
    ];

    it('when it is cut off while it writes them', async () => {
      const end = await run(
        new MockLanguageModelV4({
          doStream: async () => ({ stream: hanging(streamed) }),
        }),
        undefined,
        { tools: look(() => 'found'), timeouts: { totalWithToolsMs: 100 } },
      );
      // 9 characters: 3 tokens.
      expect(end.usage).toMatchObject({ outputTokens: 3, charged: true });
    });

    it('once when they arrive in pieces and then whole', async () => {
      const end = await run(
        steps(
          [
            ...streamed,
            { type: 'tool-input-end', id: 'c1' },
            callTool('c1'),
            finishTools(),
          ],
          [...say('Xong.'), finishWith(1, 1)],
        ),
        undefined,
        { tools: look(() => 'found') },
      );
      expect(end.usage).toMatchObject({ outputTokens: 4, requests: 2 });
    });
  });

  it('counts every call that was made when a later one is refused', async () => {
    const refused = new APICallError({
      message: 'x',
      url: 'https://provider.example/v1',
      requestBodyValues: {},
      statusCode: 429,
    });
    const { errorCode, usage } = await run(
      steps([callTool('c1'), finishTools(10, 5)], refused),
      undefined,
      { tools: look(() => 'found') },
    );
    expect(errorCode).toBe('PROVIDER_RATE_LIMITED');
    expect(usage).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      charged: true,
      requests: 2,
    });
    const first = await run(steps(refused), undefined, {
      tools: look(() => 'found'),
    });
    expect(first.usage).toMatchObject({ charged: false, requests: 0 });
  });

  it('lands two calls of one step', async () => {
    const model = steps(
      [callTool('c1'), callTool('c2', '{"q":"b"}'), finishTools(1, 1)],
      [...say('Xong.'), finishWith(1, 1)],
    );
    const end = await run(model, undefined, {
      tools: look(async (input) => {
        const { q } = input as { q: string };
        // The first call ends last.
        await new Promise((r) => setTimeout(r, q === 'a' ? 40 : 1));
        return `found ${q}`;
      }),
    });
    expect(end.parts.slice(0, 4)).toMatchObject([
      STEP,
      { toolCallId: 'c1', output: 'found a' },
      { toolCallId: 'c2', output: 'found b' },
      STEP,
    ]);
    expect(resultsOf(model, 1)).toEqual(['found a', 'found b']);
  });

  it('cuts the oldest results when a call would carry too much', async () => {
    const big = (c: string) => c.repeat(16_000);
    let n = 0;
    const model = steps(
      [callTool('c1'), finishTools(1, 1)],
      [callTool('c2'), finishTools(1, 1)],
      [callTool('c3'), finishTools(1, 1)],
      [callTool('c4'), finishTools(1, 1)],
      [...say('Xong.'), finishWith(1, 1)],
    );
    const end = await run(model, undefined, {
      tools: look(() => big('abcd'[n++]!)),
    });
    expect(resultsOf(model, 3).map((r) => r.length)).toEqual([
      16_000, 16_000, 16_000,
    ]);
    const sent = resultsOf(model, 4);
    // One cut leaves 50 000, still too much.
    expect(sent.map((r) => r.length)).toEqual([2_000, 2_000, 16_000, 16_000]);
    expect(sent[0]).toContain('[cut');
    // What the user can read is not cut.
    expect(end.parts[1]).toMatchObject({ output: big('a') });
  });

  it('keeps nothing the database refuses', async () => {
    const end = await run(
      steps(
        [
          callTool('c1', '{"q":"a\\u0000","\\ud800k":"\\ud800"}'),
          finishTools(1, 1),
        ],
        [...say('Xong.'), finishWith(1, 1)],
      ),
      undefined,
      { tools: look(() => 'x\u0000\ud800y') },
    );
    expect(end.parts[1]).toMatchObject({
      input: { q: 'a', k: '' },
      output: 'xy',
    });
  });

  it('changes nothing in a call without tools', async () => {
    vi.mocked(streamText).mockClear();
    const end = await run(modelOf([...TEXT, callTool('c1'), finishWith(1, 1)]));
    expect(vi.mocked(streamText).mock.calls[0]![0]).toStrictEqual({
      model: expect.anything(),
      messages: expect.any(Array),
      instructions: '12345',
      abortSignal: expect.any(AbortSignal),
      maxRetries: 0,
      onError: expect.any(Function),
    });
    // A tool nobody offered is no tool activity.
    expect(end.parts).toEqual([STEP, { type: 'text', text: 'abcd' }]);
  });

  describe('that ask or write', () => {
    const NOT_RUN = 'It was not run.';
    const LIMIT =
      'The limit of 16 tool calls in one answer was reached. ' +
      'Answer with what you have.';
    const infoOf = (access: string, outcome?: string) => ({
      ...INFO,
      access,
      ...(outcome ? { outcome } : {}),
    });
    type Execute = (
      input: unknown,
      o: { abortSignal?: AbortSignal },
    ) => unknown;
    const toolOf = (access: string, execute?: Execute) =>
      dynamicTool({
        description: 'A tool',
        inputSchema: jsonSchema({ type: 'object' }),
        metadata: infoOf(access),
        ...(execute && {
          execute: async (input: unknown, o: { abortSignal?: AbortSignal }) =>
            execute(input, o),
        }),
      }) as ToolSet[string];
    /** `look` reads, `save` writes by itself, `send` and `drop` ask. */
    const kit = (over: { look?: Execute; save?: Execute } = {}): ToolSet => ({
      look: toolOf('read', over.look ?? (() => 'found')),
      save: toolOf('write', over.save ?? (() => 'saved')),
      send: toolOf('write'),
      drop: toolOf('delete'),
    });
    const toolsIn = (parts: AnswerPart[]) =>
      parts.filter((p) => p.type === 'dynamic-tool');
    const brief = (parts: AnswerPart[]) =>
      toolsIn(parts).map((p) => [
        p.toolCallId,
        p.state,
        (p.toolMetadata as { outcome?: string } | undefined)?.outcome,
      ]);
    const done = (id: string, over: Record<string, unknown> = {}): AnswerPart =>
      ({ ...toolPart({ toolCallId: id }), ...over }) as AnswerPart;
    const failed = (id: string, errorText: string, outcome?: string) =>
      done(id, {
        state: 'output-error',
        output: undefined,
        errorText,
        toolMetadata: infoOf('write', outcome),
      });
    /** What the browser holds after these parts. */
    const inBrowser = async (emitted: Part[]) => {
      let message: UIMessage | undefined;
      const stream = toUIMessageStream({
        stream: new ReadableStream<Part>({
          start(c) {
            c.enqueue({ type: 'start' });
            for (const part of emitted) c.enqueue(part);
            c.close();
          },
        }),
        redactToolErrors: false,
      });
      for await (const state of readUIMessageStream({ stream })) {
        message = state;
      }
      return message!.parts as AnswerPart[];
    };
    const collect = () => {
      const emitted: Part[] = [];
      return { emitted, emit: (part: Part) => void emitted.push(part) };
    };

    it('runs the read of a step and waits with the call that asks', async () => {
      const { emitted, emit } = collect();
      const model = steps([
        ...say('Để xem.'),
        callTool('c1'),
        callTool('c2', '{"to":"b"}', 'send'),
        finishTools(3, 2),
      ]);
      const end = await run(model, undefined, { tools: kit(), emit });
      expect(end).toMatchObject({
        status: 'waiting',
        text: 'Để xem.',
        last: { type: 'finish' },
        usage: { inputTokens: 3, outputTokens: 2, requests: 1 },
      });
      expect(end.errorCode).toBeUndefined();
      expect(end.parts.slice(2)).toEqual([
        toolPart(),
        {
          type: 'dynamic-tool',
          toolName: 'send',
          toolCallId: 'c2',
          toolMetadata: infoOf('write', 'waiting'),
          state: 'input-available',
          input: { to: 'b' },
          callProviderMetadata: { google: { thoughtSignature: 'sig-c2' } },
        },
      ]);
      expect(brief(await inBrowser(emitted))).toEqual(brief(end.parts));
      expect(JSON.stringify(emitted)).not.toContain('sig-c2');
    });

    it('waits with every call that asks', async () => {
      const end = await run(
        steps([
          callTool('c1', '{}', 'send'),
          callTool('c2', '{}', 'drop'),
          finishTools(1, 1),
        ]),
        undefined,
        { tools: kit() },
      );
      expect(end.status).toBe('waiting');
      expect(brief(end.parts)).toEqual([
        ['c1', 'input-available', 'waiting'],
        ['c2', 'input-available', 'waiting'],
      ]);
    });

    it('lets only the first of two calls with one id wait, and shows that one', async () => {
      const { emitted, emit } = collect();
      const end = await run(
        steps([
          callTool('c1', '{"n":1}', 'send'),
          callTool('c1', '{"n":2}', 'drop'),
          finishTools(1, 1),
        ]),
        undefined,
        { tools: kit(), emit },
      );
      expect(end.status).toBe('waiting');
      expect(toolsIn(end.parts)).toMatchObject([
        { input: { n: 1 }, state: 'input-available' },
        { input: { n: 2 }, state: 'output-error', errorText: NOT_RUN },
      ]);
      const shown = toolsIn(await inBrowser(emitted));
      expect(shown).toMatchObject([
        { toolName: 'send', input: { n: 1 }, state: 'input-available' },
      ]);
    });

    it('does not give the result of a read to a waiting call with its id', async () => {
      const end = await run(
        steps([
          callTool('c1'),
          callTool('c1', '{}', 'send'),
          finishTools(1, 1),
        ]),
        undefined,
        { tools: kit() },
      );
      expect(brief(end.parts)).toEqual([
        ['c1', 'output-available', undefined],
        ['c1', 'input-available', 'waiting'],
      ]);
    });

    it('runs a write once when the model repeats its id in a step', async () => {
      const save = vi.fn(() => 'saved');
      const end = await run(
        steps(
          [
            callTool('c1', '{"n":1}', 'save'),
            callTool('c1', '{"n":2}', 'save'),
            finishTools(1, 1),
          ],
          [...say('Xong.'), finishWith(1, 1)],
        ),
        undefined,
        { tools: kit({ save }) },
      );
      expect(save.mock.calls).toEqual([[{ n: 1 }, expect.anything()]]);
      expect(end.status).toBe('complete');
      expect(toolsIn(end.parts)).toMatchObject([
        { state: 'output-available', output: 'saved' },
        { state: 'output-error', errorText: NOT_RUN },
      ]);
    });

    it.each([
      ['an error', [error(500)], undefined, 'error'],
      [
        'its length limit',
        [
          {
            ...(finishWith(1, 1) as Extract<Chunk, { type: 'finish' }>),
            finishReason: { unified: 'length', raw: undefined },
          } as Chunk,
        ],
        undefined,
        'complete',
      ],
      ['a timeout', undefined, 'timeout', 'error'],
      ['a stop', undefined, 'stop', 'stopped'],
    ] as const)(
      'waits with nothing after %s',
      async (_name, rest, cut, status) => {
        const abort = new AbortController();
        const asked = callTool('c1', '{}', 'send');
        const model = rest
          ? steps([asked, ...rest])
          : new MockLanguageModelV4({
              doStream: async () => ({ stream: hanging([asked]) }),
            });
        const end = await run(model, abort, {
          tools: kit(),
          timeouts: cut === 'timeout' ? { totalWithToolsMs: 80 } : {},
          emit: (part) => {
            if (cut === 'stop' && part.type === 'tool-call') {
              abort.abort(CLIENT_STOP);
            }
          },
        });
        expect(end.status).toBe(status);
        expect(toolsIn(end.parts)).toMatchObject([
          { state: 'output-error', errorText: NOT_RUN },
        ]);
        expect(brief(end.parts)[0]![2]).toBeUndefined();
      },
    );

    it.each(['blocked', 'needs_auth', 'unknown'] as const)(
      'tells the browser and the store that a call ended as %s',
      async (outcome) => {
        const { emitted, emit } = collect();
        const model = steps(
          [callTool('c1', '{}', 'save'), finishTools(1, 1)],
          [...say('Không được.'), finishWith(1, 1)],
        );
        const end = await run(model, undefined, {
          emit,
          tools: kit({
            save: () => {
              throw new ToolFailure('no luck', outcome);
            },
          }),
        });
        expect(end.status).toBe('complete');
        expect(brief(end.parts)).toEqual([['c1', 'output-error', outcome]]);
        expect(brief(await inBrowser(emitted))).toEqual(brief(end.parts));
        expect(resultsOf(model, 1)).toEqual(['no luck']);
      },
    );

    describe('before a write', () => {
      it('stores every call of the step, then sends it', async () => {
        const log: string[] = [];
        const stored: AnswerPart[][] = [];
        const end = await run(
          steps([
            ...say('Để ghi.'),
            callTool('c1', '{"n":1}', 'save'),
            callTool('c2', '{"n":2}', 'save'),
            callTool('c3', '{}', 'send'),
            finishTools(1, 1),
          ]),
          undefined,
          {
            tools: kit({
              save: async (input) => {
                const { n } = input as { n: number };
                log.push(`run ${n}`);
                await new Promise((r) => setTimeout(r, 40));
                return 'saved';
              },
            }),
            beforeWrite: async (parts) => {
              const n = stored.push(parts);
              log.push(`store ${n}`);
              await new Promise((r) => setTimeout(r, 10));
              log.push(`stored ${n}`);
            },
          },
        );
        // One after another, each before its own call.
        expect(log.indexOf('stored 1')).toBeLessThan(log.indexOf('run 1'));
        expect(log.indexOf('stored 1')).toBeLessThan(log.indexOf('store 2'));
        expect(log.indexOf('stored 2')).toBeLessThan(log.indexOf('run 2'));
        expect(log).toHaveLength(6);
        expect(stored[0]!.slice(0, 2)).toEqual([
          STEP,
          { type: 'text', text: 'Để ghi.' },
        ]);
        expect(stored.map(brief)).toEqual([
          [
            ['c1', 'output-error', 'unknown'],
            ['c2', 'output-error', undefined],
            ['c3', 'output-error', undefined],
          ],
          [
            ['c1', 'output-error', 'unknown'],
            ['c2', 'output-error', 'unknown'],
            ['c3', 'output-error', undefined],
          ],
        ]);
        expect(end.status).toBe('waiting');
        expect(brief(end.parts)).toEqual([
          ['c1', 'output-available', undefined],
          ['c2', 'output-available', undefined],
          ['c3', 'input-available', 'waiting'],
        ]);
      });

      it('is not asked for a read', async () => {
        const beforeWrite = vi.fn(async () => {});
        await run(steps([callTool('c1'), finishTools(1, 1)], TEXT), undefined, {
          tools: kit(),
          beforeWrite,
        });
        expect(beforeWrite).not.toHaveBeenCalled();
      });

      it('sends nothing and fails when storing fails', async () => {
        const save = vi.fn(() => 'saved');
        const model = steps(
          [
            callTool('c1', '{}', 'save'),
            callTool('c2', '{}', 'save'),
            finishTools(5, 2),
          ],
          TEXT,
        );
        const beforeWrite = vi.fn(() => Promise.reject(new Error('db')));
        const end = await run(model, undefined, {
          tools: kit({ save }),
          beforeWrite,
        });
        await new Promise((r) => setTimeout(r, 20));
        expect(save).not.toHaveBeenCalled();
        expect(beforeWrite).toHaveBeenCalledTimes(1);
        expect(model.doStreamCalls).toHaveLength(1);
        expect(end).toMatchObject({
          status: 'error',
          errorCode: 'INTERNAL',
          last: { type: 'error' },
          usage: { inputTokens: 5, outputTokens: 2, requests: 1 },
        });
        for (const part of toolsIn(end.parts)) {
          expect(part).toMatchObject({ errorText: NOT_RUN });
        }
      });

      it('has finished storing when a stop ends the answer', async () => {
        const abort = new AbortController();
        let stored = false;
        await run(
          steps([callTool('c1', '{}', 'save'), finishTools(1, 1)]),
          abort,
          {
            tools: kit(),
            beforeWrite: async () => {
              abort.abort(CLIENT_STOP);
              await new Promise((r) => setTimeout(r, 40));
              stored = true;
            },
          },
        );
        // Else the snapshot could land on top of the final answer.
        expect(stored).toBe(true);
      });

      it('stores no text that the database refuses', async () => {
        const stored: AnswerPart[][] = [];
        await run(
          steps(
            [
              ...say('a\u0000\ud800b'),
              callTool('c1', '{}', 'save'),
              finishTools(1, 1),
            ],
            TEXT,
          ),
          undefined,
          {
            tools: kit(),
            beforeWrite: async (parts) => void stored.push(parts),
          },
        );
        expect(stored[0]![1]).toEqual({ type: 'text', text: 'a\ufffdb' });
      });

      it('does not send a write that was stopped while it was stored', async () => {
        const abort = new AbortController();
        const save = vi.fn(() => 'saved');
        const end = await run(
          steps([callTool('c1', '{}', 'save'), finishTools(1, 1)]),
          abort,
          {
            tools: kit({ save }),
            beforeWrite: async () => abort.abort(CLIENT_STOP),
          },
        );
        await new Promise((r) => setTimeout(r, 20));
        expect(save).not.toHaveBeenCalled();
        expect(end.status).toBe('stopped');
        expect(toolsIn(end.parts)).toMatchObject([{ errorText: NOT_RUN }]);
        expect(brief(end.parts)[0]![2]).toBeUndefined();
      });
    });

    it.each(['stop', 'timeout'])(
      'does not know about a write that a %s cut off',
      async (cut) => {
        const abort = new AbortController();
        const { emitted, emit } = collect();
        const never = () => new Promise(() => undefined);
        const end = await run(
          steps([
            callTool('c1', '{}', 'save'),
            callTool('c2'),
            callTool('c3', '{}', 'send'),
            finishTools(1, 1),
          ]),
          abort,
          {
            emit,
            timeouts: cut === 'timeout' ? { totalWithToolsMs: 80 } : {},
            tools: kit({
              look: never,
              save: () => {
                if (cut === 'stop') {
                  setTimeout(() => abort.abort(CLIENT_STOP), 10);
                }
                return never();
              },
            }),
          },
        );
        expect(end.status).toBe(cut === 'stop' ? 'stopped' : 'error');
        expect(brief(end.parts)).toEqual([
          ['c1', 'output-error', 'unknown'],
          ['c2', 'output-error', undefined],
          ['c3', 'output-error', undefined],
        ]);
        expect(toolsIn(end.parts)).toMatchObject([
          {},
          { errorText: STOPPED },
          { errorText: NOT_RUN },
        ]);
        expect(brief(await inBrowser(emitted))).toEqual(brief(end.parts));
      },
    );

    describe('and go on', () => {
      const before = (...tools: AnswerPart[]): AnswerPart[] => [
        { type: 'step-start' },
        { type: 'text', text: 'Để gửi.' },
        ...tools,
      ];
      /** `count` finished steps of one call each. */
      const stepsDone = (count: number): AnswerPart[] =>
        Array.from({ length: count }, (_, i) => [
          { type: 'step-start' as const },
          done(`r${i}`),
        ]).flat();

      it('with a result, and finishes', async () => {
        const { emitted, emit } = collect();
        const resume = before(done('c1'), failed('c2', 'no', 'denied'));
        const copy = structuredClone(resume);
        const model = steps([
          ...say('Đã gửi.'),
          finishWith(undefined, undefined),
        ]);
        const end = await run(model, undefined, { tools: kit(), resume, emit });
        expect(end).toMatchObject({
          status: 'complete',
          text: 'Để gửi.\n\nĐã gửi.',
        });
        expect(end.parts).toEqual([
          ...copy,
          STEP,
          { type: 'text', text: 'Đã gửi.' },
        ]);
        expect(resume).toEqual(copy);
        expect(resultsOf(model, 0)).toEqual(['found', 'no']);
        // Only what is new: ceil(7 / 3) tokens, and one request.
        expect(end.usage).toMatchObject({ outputTokens: 3, requests: 1 });
        const sent = emitted.flatMap((p) =>
          p.type === 'text-delta' ? [p.text] : [],
        );
        expect(sent).toEqual(['Đã gửi.']);
        expect(emitted.some((p) => p.type.startsWith('tool-'))).toBe(false);
      });

      it('gives the provider its own data back unchanged', async () => {
        const model = steps([...say('Xong.'), finishWith(1, 1)]);
        await run(model, undefined, {
          tools: kit(),
          resume: before(done('c1')),
        });
        expect(promptOf(model, 0).slice(-2)).toMatchObject([
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Để gửi.' },
              {
                type: 'tool-call',
                toolCallId: 'c1',
                input: { q: 'a' },
                providerOptions: { google: { thoughtSignature: 'sig-c1' } },
              },
            ],
          },
          { role: 'tool', content: [{ toolCallId: 'c1' }] },
        ]);
      });

      it('keeps the parts when the client was gone before', async () => {
        const abort = new AbortController();
        abort.abort(CLIENT_STOP);
        const model = steps(TEXT);
        const resume = before(done('c1'));
        const end = await run(model, abort, { tools: kit(), resume });
        expect(model.doStreamCalls).toHaveLength(0);
        expect(end).toMatchObject({
          status: 'stopped',
          text: 'Để gửi.',
          parts: resume,
          usage: { requests: 0 },
        });
      });

      it('concludes without tools after eight steps', async () => {
        const model = steps([...say('Hết.'), finishWith(1, 1)]);
        const end = await run(model, undefined, {
          tools: kit(),
          resume: stepsDone(8),
        });
        expect(model.doStreamCalls.map((c) => c.toolChoice?.type)).toEqual([
          'none',
        ]);
        expect(end).toMatchObject({ status: 'complete', text: 'Hết.' });
      });

      it('has the steps that are left', async () => {
        const model = steps(
          [callTool('c1'), finishTools(1, 1)],
          [...say('Hết.'), finishWith(1, 1)],
        );
        await run(model, undefined, { tools: kit(), resume: stepsDone(7) });
        expect(model.doStreamCalls.map((c) => c.toolChoice?.type)).toEqual([
          'auto',
          'none',
        ]);
      });

      it('counts the calls that reached an app before', async () => {
        const look = vi.fn(() => 'found');
        const ids = (n: number) => Array.from({ length: n }, (_, i) => `n${i}`);
        const resume: AnswerPart[] = [
          { type: 'step-start' },
          ...Array.from({ length: 12 }, (_, i) => done(`r${i}`)),
          failed('u', 'lost', 'unknown'),
          failed('f', 'the app said no'),
          // None of these did.
          failed('d', 'declined', 'denied'),
          failed('b', 'blocked', 'blocked'),
          failed('a', 'log in', 'needs_auth'),
          failed('n', NOT_RUN),
          failed('l', LIMIT),
        ];
        const end = await run(
          steps(
            [...ids(4).map((id) => callTool(id)), finishTools(1, 1)],
            [...say('Xong.'), finishWith(1, 1)],
          ),
          undefined,
          { tools: { look: kit({ look }).look! }, resume },
        );
        expect(look).toHaveBeenCalledTimes(2);
        expect(toolsIn(end.parts).slice(-2)).toMatchObject([
          { errorText: LIMIT },
          { errorText: LIMIT },
        ]);
      });

      it('lets no more calls wait than the limit allows', async () => {
        const look = vi.fn(() => 'found');
        const resume: AnswerPart[] = [
          { type: 'step-start' },
          ...Array.from({ length: 15 }, (_, i) => done(`r${i}`)),
        ];
        const end = await run(
          steps([
            callTool('n1'),
            callTool('n2', '{}', 'send'),
            callTool('n3', '{}', 'send'),
            finishTools(1, 1),
          ]),
          undefined,
          { tools: kit({ look }), resume },
        );
        expect(look).not.toHaveBeenCalled();
        expect(end.status).toBe('waiting');
        expect(toolsIn(end.parts).slice(-3)).toMatchObject([
          { errorText: LIMIT },
          { toolMetadata: { outcome: 'waiting' } },
          { errorText: LIMIT },
        ]);
      });

      it('concludes when the limit is used up and a tool would ask', async () => {
        const model = steps([...say('Hết.'), finishWith(1, 1)]);
        await run(model, undefined, {
          tools: kit(),
          resume: [
            { type: 'step-start' },
            ...Array.from({ length: 16 }, (_, i) => done(`r${i}`)),
          ],
        });
        expect(model.doStreamCalls[0]!.toolChoice).toEqual({ type: 'none' });
      });

      it.each([true, false])(
        'keeps old results within the limit of a call (apps left: %s)',
        async (apps) => {
          const model = steps([...say('Xong.'), finishWith(1, 1)]);
          const resume = [1, 2, 3, 4].flatMap((n) => [
            { type: 'step-start' as const },
            done(`r${n}`, { output: String(n).repeat(16_000) }),
          ]);
          const end = await run(model, undefined, {
            resume,
            ...(apps ? { tools: kit() } : {}),
          });
          expect(resultsOf(model, 0).map((r) => r.length)).toEqual([
            2_000, 2_000, 16_000, 16_000,
          ]);
          expect(end.parts.slice(0, 8)).toEqual(resume);
        },
      );

      it('may wait again', async () => {
        const end = await run(
          steps([callTool('c2', '{}', 'send'), finishTools(1, 1)]),
          undefined,
          { tools: kit(), resume: before(done('c1')) },
        );
        expect(end.status).toBe('waiting');
        expect(brief(end.parts)).toEqual([
          ['c1', 'output-available', undefined],
          ['c2', 'input-available', 'waiting'],
        ]);
      });

      describe('with another provider than the one that called', () => {
        /** The request the real provider package makes; nothing leaves. */
        const requestOf = async (
          make: (fetch: typeof globalThis.fetch) => ModelCall['model'],
          callProviderMetadata: Record<string, unknown>,
        ) => {
          let body: unknown;
          const model = make(async (_url, init) => {
            body = JSON.parse(init!.body as string);
            return new Response('{}', { status: 500 });
          });
          await run(model, undefined, {
            tools: kit(),
            resume: before(done('c1', { callProviderMetadata })),
          });
          return body;
        };
        const gemini = (fetch: typeof globalThis.fetch) =>
          createGoogleGenerativeAI({ apiKey: 'test', fetch })(
            MODELS.find((m) => m.provider === 'gemini')!.providerModelId,
          );
        const openrouter = (fetch: typeof globalThis.fetch) =>
          createOpenRouter({ apiKey: 'test', fetch }).chat(
            MODELS.find((m) => m.provider === 'openrouter')!.providerModelId,
          );
        const reasoning = {
          openrouter: {
            reasoning_details: [
              { type: 'reasoning.text', text: 'hm', format: 'unknown' },
            ],
          },
        };
        const signed = { google: { thoughtSignature: 'sig-c1' } };

        it.each([
          ['its own signature', signed, 'sig-c1'],
          [
            'the placeholder for a call of OpenRouter',
            reasoning,
            'skip_thought_signature_validator',
          ],
        ])('Gemini gets %s', async (_name, data, thoughtSignature) => {
          const warn = vi.spyOn(console, 'warn').mockReturnValue();
          const info = vi.spyOn(console, 'info').mockReturnValue();
          const body = await requestOf(gemini, data);
          warn.mockRestore();
          info.mockRestore();
          expect(body).toMatchObject({
            contents: expect.arrayContaining([
              {
                role: 'model',
                parts: [
                  { text: 'Để gửi.' },
                  {
                    functionCall: { name: 'look', args: { q: 'a' } },
                    thoughtSignature,
                  },
                ].map((p) =>
                  expect.objectContaining(
                    'functionCall' in p
                      ? {
                          ...p,
                          functionCall: expect.objectContaining(p.functionCall),
                        }
                      : p,
                  ),
                ),
              },
            ]),
          });
          expect(JSON.stringify(body)).not.toContain('reasoning_details');
        });

        it.each([
          ['its own reasoning', reasoning, true],
          ['nothing of Gemini', signed, false],
        ])('OpenRouter gets %s', async (_name, data, own) => {
          const body = await requestOf(openrouter, data);
          const { messages } = body as {
            messages: Record<string, unknown>[];
          };
          expect(messages.slice(-2)).toMatchObject([
            { role: 'assistant', tool_calls: [{ id: 'c1' }] },
            { role: 'tool', tool_call_id: 'c1', content: 'found' },
          ]);
          expect(messages.at(-2)!.reasoning_details !== undefined).toBe(own);
          expect(JSON.stringify(body)).not.toContain('sig-c1');
        });
      });
    });
  });
});
