import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import {
  convertToModelMessages,
  dynamicTool,
  jsonSchema,
  readUIMessageStream,
  toUIMessageStream,
} from 'ai';
import type { ToolSet, UIMessage } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import {
  type Chunk,
  TEXT,
  finishWith,
  error,
  run,
  STEP,
  INFO,
  STOPPED,
  callTool,
  finishTools,
  say,
  steps,
  hanging,
  toolPart,
  promptOf,
  resultsOf,
} from '../../../test/utils/answer-run.js';
import { canContinue, keptParts } from '@ai-chatbot/shared';
import { MODELS } from '../ai/models.config.js';
import { ToolFailure } from '../plugins/tool-failure.js';
import type { AnswerPart } from './answer-parts.js';
import { CLIENT_STOP } from './answer-stream.js';
import type { ModelCall, Part } from './answer-stream.js';

vi.mock('ai', async (load) => {
  const real = await load<typeof import('ai')>();
  return {
    ...real,
    convertToModelMessages: vi.fn(real.convertToModelMessages),
  };
});

describe('tools of runAnswer that ask or write', () => {
  const NOT_RUN = 'It was not run.';
  const LIMIT =
    'The limit of 16 tool calls in one answer was reached. ' +
    'Answer with what you have.';
  const infoOf = (access: string, outcome?: string) => ({
    ...INFO,
    access,
    ...(outcome ? { outcome } : {}),
  });
  type Execute = (input: unknown, o: { abortSignal?: AbortSignal }) => unknown;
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

  describe('and share an id in one step', () => {
    /** `kit` with a `drop` that runs by itself. */
    const setup = () => {
      const ran: string[] = [];
      const note = (name: string) => (input: unknown) => {
        ran.push(`${name} ${JSON.stringify(input)}`);
        return `${name} done`;
      };
      return {
        ran,
        tools: {
          ...kit({ look: note('look'), save: note('save') }),
          wipe: toolOf('delete', note('wipe')),
        } as ToolSet,
      };
    };
    const first = '{"n":1}';
    const second = '{"n":2}';

    it.each([
      ['two calls of one automatic tool', 'save', 'save'],
      ['calls of two automatic tools', 'save', 'wipe'],
      ['a read and an automatic write', 'look', 'save'],
      ['two reads', 'look', 'look'],
    ])('runs only the first of %s', async (_name, a, b) => {
      const { ran, tools } = setup();
      const { emitted, emit } = collect();
      const end = await run(
        steps(
          [
            callTool('c1', first, a),
            callTool('c1', second, b),
            finishTools(1, 1),
          ],
          [...say('Xong.'), finishWith(1, 1)],
        ),
        undefined,
        { tools, emit },
      );
      expect(ran).toEqual([`${a} ${first}`]);
      expect(end.status).toBe('complete');
      expect(toolsIn(end.parts)).toMatchObject([
        { toolName: a, state: 'output-available', output: `${a} done` },
        { toolName: b, state: 'output-error', errorText: NOT_RUN },
      ]);
      expect(toolsIn(await inBrowser(emitted))).toMatchObject([
        { toolName: a, input: { n: 1 }, state: 'output-available' },
      ]);
    });

    it.each(['save', 'look'])(
      'waits with a call that asks and does not run %s after it',
      async (name) => {
        const { ran, tools } = setup();
        const { emitted, emit } = collect();
        const end = await run(
          steps([
            callTool('c1', first, 'send'),
            callTool('c1', second, name),
            finishTools(1, 1),
          ]),
          undefined,
          { tools, emit },
        );
        expect(ran).toEqual([]);
        expect(end.status).toBe('waiting');
        expect(toolsIn(end.parts)).toMatchObject([
          { toolName: 'send', toolMetadata: { outcome: 'waiting' } },
          { toolName: name, errorText: NOT_RUN },
        ]);
        expect(toolsIn(await inBrowser(emitted))).toMatchObject([
          { toolName: 'send', input: { n: 1 }, state: 'input-available' },
        ]);
      },
    );

    it.each(['save', 'look'])(
      'fails, to be gone on with, when a call that asks repeats the id of %s',
      async (name) => {
        const { ran, tools } = setup();
        const { emitted, emit } = collect();
        const end = await run(
          steps([
            callTool('c1', first, name),
            callTool('c1', second, 'send'),
            finishTools(1, 1),
          ]),
          undefined,
          { tools, emit },
        );
        expect(ran).toEqual([`${name} ${first}`]);
        expect(end).toMatchObject({
          status: 'error',
          errorCode: 'INTERNAL',
          last: { type: 'error' },
        });
        expect(toolsIn(end.parts)).toMatchObject([
          { toolName: name, state: 'output-available' },
          { toolName: 'send', state: 'output-error', errorText: NOT_RUN },
        ]);
        expect(toolsIn(await inBrowser(emitted))).toMatchObject([
          { toolName: name, state: 'output-available' },
        ]);
        expect(canContinue(end)).toBe(true);

        const again = await run(
          steps([...say('Xong.'), finishWith(1, 1)]),
          undefined,
          { tools, resume: keptParts(end.parts) },
        );
        expect(again.status).toBe('complete');
        expect(ran).toHaveLength(1);
      },
    );

    it('waits when another call of the step can', async () => {
      const { tools } = setup();
      const end = await run(
        steps([
          callTool('c1', first, 'save'),
          callTool('c1', second, 'send'),
          callTool('c2', first, 'drop'),
          finishTools(1, 1),
        ]),
        undefined,
        { tools },
      );
      expect(end.status).toBe('waiting');
      expect(brief(end.parts)).toEqual([
        ['c1', 'output-available', undefined],
        ['c1', 'output-error', undefined],
        ['c2', 'input-available', 'waiting'],
      ]);
    });

    it('keeps the error of a broken repeat away from the first call', async () => {
      const { tools } = setup();
      const end = await run(
        steps(
          [
            callTool('c1', first, 'save'),
            callTool('c1', '{"n', 'save'),
            finishTools(1, 1),
          ],
          [...say('Xong.'), finishWith(1, 1)],
        ),
        undefined,
        { tools },
      );
      expect(toolsIn(end.parts)).toMatchObject([
        { state: 'output-available', output: 'save done' },
        { state: 'output-error', errorText: NOT_RUN },
      ]);
    });
  });

  it('stores nothing for a blocked write and never calls it unknown', async () => {
    const stored: AnswerPart[][] = [];
    const wipe = {
      ...toolOf('delete', () => {
        throw new ToolFailure('blocked by the user', 'blocked');
      }),
      metadata: infoOf('delete', 'blocked'),
    } as ToolSet[string];
    const beforeWrite = async (parts: AnswerPart[]) => void stored.push(parts);
    const end = await run(
      steps(
        [callTool('c1', '{}', 'wipe'), finishTools(1, 1)],
        [
          callTool('c2', '{}', 'wipe'),
          callTool('c3', '{}', 'save'),
          finishTools(1, 1),
        ],
        [...say('Xong.'), finishWith(1, 1)],
      ),
      undefined,
      { tools: { ...kit(), wipe }, beforeWrite },
    );
    expect(brief(end.parts)).toEqual([
      ['c1', 'output-error', 'blocked'],
      ['c2', 'output-error', 'blocked'],
      ['c3', 'output-available', undefined],
    ]);
    expect(stored.map(brief)).toEqual([
      [
        ['c1', 'output-error', 'blocked'],
        ['c2', 'output-error', 'blocked'],
        ['c3', 'output-error', 'unknown'],
      ],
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

    it('ends as an error when the parts cannot be read', async () => {
      vi.mocked(convertToModelMessages).mockRejectedValueOnce(new Error('x'));
      const model = steps(TEXT);
      const resume = before(done('c1'));
      const end = await run(model, undefined, { tools: kit(), resume });
      expect(model.doStreamCalls).toHaveLength(0);
      expect(end).toMatchObject({
        status: 'error',
        errorCode: 'INTERNAL',
        parts: resume,
        text: 'Để gửi.',
        last: { type: 'error' },
        usage: { charged: false, requests: 0 },
      });
    });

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
