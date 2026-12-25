import { Logger } from '@nestjs/common';
import {
  APICallError,
  dynamicTool,
  jsonSchema,
  simulateReadableStream,
  streamText,
} from 'ai';
import type { ToolSet } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { CLIENT_STOP, DEFAULT_TIMEOUTS, runAnswer } from './answer-stream.js';
import type { ChatTimeouts, Part } from './answer-stream.js';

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
  model: MockLanguageModelV4,
  abort = new AbortController(),
  {
    emit = (_part: Part) => {},
    timeouts = {},
    tools,
  }: {
    emit?: (part: Part) => void;
    timeouts?: Partial<ChatTimeouts>;
    tools?: ToolSet;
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
    },
    {
      abort,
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
});
