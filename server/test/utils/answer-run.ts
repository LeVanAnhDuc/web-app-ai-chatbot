import type { Logger } from '@nestjs/common';
import {
  APICallError,
  dynamicTool,
  jsonSchema,
  simulateReadableStream,
} from 'ai';
import type { ToolSet } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { vi } from 'vitest';
import type { AnswerPart } from '../../src/modules/chat/answer-parts.js';
import {
  DEFAULT_TIMEOUTS,
  runAnswer,
} from '../../src/modules/chat/answer-stream.js';
import type {
  ChatTimeouts,
  ModelCall,
  Part,
} from '../../src/modules/chat/answer-stream.js';

/** Runs of `runAnswer` with a model that says what the test tells it to. */

export type Chunk =
  Awaited<
    ReturnType<MockLanguageModelV4['doStream']>
  >['stream'] extends ReadableStream<infer C>
    ? C
    : never;

export const TEXT: Chunk[] = [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: 'abcd' },
];
export const finishWith = (input?: number, output?: number): Chunk => ({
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
export const error = (statusCode: number): Chunk => ({
  type: 'error',
  error: new APICallError({
    message: 'x',
    url: 'https://provider.example/v1',
    requestBodyValues: {},
    statusCode,
  }),
});

export const modelOf = (chunks: Chunk[]) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks,
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });

export const run = (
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

export const STEP = { type: 'step-start' };
export const INFO = {
  pluginId: 'p1',
  plugin: 'Wiki',
  label: 'Đọc trang',
  access: 'read',
};
export const STOPPED = 'Stopped before it finished.';

export const callTool = (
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
export const finishTools = (input?: number, output?: number): Chunk => ({
  ...(finishWith(input, output) as Extract<Chunk, { type: 'finish' }>),
  finishReason: { unified: 'tool-calls', raw: undefined },
});
export const say = (text: string): Chunk[] => [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: text },
  { type: 'text-end', id: 't1' },
];
export const streamOf = (chunks: Chunk[]): ReadableStream<Chunk> =>
  simulateReadableStream({
    chunks,
    initialDelayInMs: null,
    chunkDelayInMs: null,
  });
/** The answer of each model call in turn; an Error refuses the call. */
export const steps = (...answers: (Chunk[] | Error)[]) => {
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
export const hanging = (chunks: Chunk[]): ReadableStream<Chunk> =>
  new ReadableStream<Chunk>({
    start: (c) => chunks.forEach((chunk) => c.enqueue(chunk)),
  });
export const look = (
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
export const toolPart = (over: Record<string, unknown> = {}) => ({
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
export const promptOf = (model: MockLanguageModelV4, call: number) =>
  model.doStreamCalls[call]!.prompt;
/** The tool results a model call was given, oldest first. */
export const resultsOf = (model: MockLanguageModelV4, call: number) =>
  promptOf(model, call).flatMap((m) =>
    m.role === 'tool'
      ? m.content.flatMap((p) =>
          p.type === 'tool-result' && 'value' in p.output
            ? [p.output.value as string]
            : [],
        )
      : [],
  );
