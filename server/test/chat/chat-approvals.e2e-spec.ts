import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ChatService } from '../../src/modules/chat/chat.service.js';
import { UsageService } from '../../src/modules/usage/usage.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import {
  error,
  hanging,
  promptOf,
  resultsOf,
  say,
  steps,
} from '../utils/answer-run.js';
import {
  callsOf,
  chunksOf,
  concludes,
  MODEL,
  OTHER_MODEL,
  startChatWithApps,
  wants,
} from '../utils/chat-apps.js';
import type { ChatWithApps } from '../utils/chat-apps.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

/** Resolved by the test. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

describe.skipIf(!hasDb)('POST /chat/approvals (e2e)', () => {
  let chat: ChatWithApps;

  beforeAll(async () => {
    chat = await startChatWithApps();
  });
  beforeEach(() => chat.reset());
  afterEach(() => {
    vi.restoreAllMocks();
    chat.app.get(ChatService).setTimeoutsForTests();
  });
  afterAll(() => chat.close());

  /** An answer that waits with `calls`; the model goes on with `then`. */
  const waiting = async (
    calls: Parameters<typeof wants>,
    ...then: Parameters<typeof steps>
  ) => {
    const model = chat.useModel(
      steps(wants(...calls), ...(then.length > 0 ? then : [concludes()])),
    );
    await chat.ask().expect(200);
    const row = await chat.answer();
    expect(row.status).toBe('waiting');
    return { model, id: row.id, row };
  };
  /** No call may reach a provider without its result. */
  const expectAnswered = (model: MockLanguageModelV4, call: number) => {
    const ids = (type: string) =>
      promptOf(model, call).flatMap((m) =>
        typeof m.content === 'string'
          ? []
          : m.content.flatMap((p) =>
              p.type === type && 'toolCallId' in p ? [p.toolCallId] : [],
            ),
      );
    expect(ids('tool-result')).toEqual(ids('tool-call'));
  };

  it('runs an approved call once, as it was shown, and goes on in the same message', async () => {
    const { model, id, row } = await waiting([['c1', 'save', 'quýt']]);
    expect(chat.fake.calls).toEqual([]);
    chat.toolsDo(() => 'saved');
    const res = await chat.approve(row, { c1: true }).expect(200);

    expect(chat.fake.calls).toEqual([{ name: 'save', args: { q: 'quýt' } }]);
    const after = await chat.answer();
    expect(after).toMatchObject({
      id,
      seq: row.seq,
      status: 'complete',
      searchText: 'xong.',
    });
    const [call] = callsOf(after.parts);
    expect(call).toMatchObject({
      state: 'output-available',
      output: 'saved',
      toolMetadata: { access: 'write', approved: true },
    });
    expect(call!.toolMetadata).not.toHaveProperty('outcome');
    expect(resultsOf(model, 1)).toEqual(['saved']);
    expectAnswered(model, 1);
    expect(await chat.counted()).toEqual({ turns: 1, requests: 2 });

    const chunks = chunksOf(res.text);
    expect(chunks.filter((c) => c.type === 'start')).toEqual([
      { type: 'start', messageId: id, messageMetadata: { modelId: MODEL } },
    ]);
    expect(chunks.slice(1, 4)).toMatchObject([
      { type: 'tool-input-available', toolCallId: 'c1' },
      { type: 'tool-output-available', toolCallId: 'c1', output: 'saved' },
      { type: 'start-step' },
    ]);
    expect(chunks[1]).not.toHaveProperty('toolMetadata.outcome');
    expect(chunks.at(-1)).toMatchObject({ type: 'finish' });
  });

  it('runs nothing that was declined, and tells the model', async () => {
    const { model, id, row } = await waiting([['c1', 'save']]);
    const res = await chat.approve(row, { c1: false }).expect(200);
    expect(chat.fake.calls).toEqual([]);
    expect(resultsOf(model, 1)).toEqual([
      'The user declined this call, so nothing was done.',
    ]);
    const after = await chat.answer();
    expect(after).toMatchObject({ id, status: 'complete' });
    expect(callsOf(after.parts)).toMatchObject([
      { state: 'output-error', toolMetadata: { outcome: 'denied' } },
    ]);
    expect(chunksOf(res.text)[1]).toMatchObject({
      type: 'tool-output-error',
      toolMetadata: { outcome: 'denied' },
    });
  });

  it('takes mixed answers, and runs the approved calls in order', async () => {
    const { model, row } = await waiting([
      ['c1', 'save', 'a'],
      ['c2', 'wipe', 'b'],
      ['c3', 'send', 'c'],
    ]);
    await chat.approve(row, { c3: true, c2: false, c1: true }).expect(200);
    expect(chat.fake.calls).toEqual([
      { name: 'save', args: { q: 'a' } },
      { name: 'send', args: { q: 'c' } },
    ]);
    expect(resultsOf(model, 1)).toHaveLength(3);
    expectAnswered(model, 1);
  });

  it('stores after each call, the ones to come as not known', async () => {
    const { row } = await waiting([
      ['c1', 'save'],
      ['c2', 'send'],
    ]);
    const seen: unknown[] = [];
    chat.toolsDo(async () => {
      const row = await chat.answer();
      seen.push([row.status, ...callsOf(row.parts).map((c) => c.state)]);
      expect(callsOf(row.parts)[1]!.toolMetadata).toMatchObject({
        outcome: 'unknown',
        approved: true,
      });
      return 'ok';
    });
    await chat.approve(row, { c1: true, c2: true }).expect(200);
    expect(seen).toEqual([
      ['stopped', 'output-error', 'output-error'],
      ['stopped', 'output-available', 'output-error'],
    ]);
  });

  it('runs a call once when two requests approve it at the same time', async () => {
    const { row } = await waiting([['c1', 'save']]);
    const both = await Promise.all([
      chat.approve(row, { c1: true }),
      chat.approve(row, { c1: true }),
    ]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    expect(both.find((r) => r.status === 409)!.body).toEqual({
      code: 'APPROVAL_GONE',
    });
    expect(chat.fake.calls).toHaveLength(1);
    // And later.
    const late = await chat.approve(row, { c1: true }).expect(409);
    expect(late.body).toEqual({ code: 'APPROVAL_GONE' });
    expect(chat.fake.calls).toHaveLength(1);
  });

  it('says CHAT_BUSY while another turn has the conversation', async () => {
    const { row } = await waiting([['c1', 'save']]);
    const release = chat.app.get(ChatService).tryLock(chat.conv)!;
    const busy = await chat.approve(row, { c1: true }).expect(409);
    expect(busy.body).toEqual({ code: 'CHAT_BUSY' });
    release();
    await chat.approve(row, { c1: true }).expect(200);
  });

  it.each<[string, () => Promise<unknown>, string | undefined]>([
    ['blocked', () => chat.setRule('save', 'block').expect(200), 'blocked'],
    [
      'disconnected',
      () =>
        chat.prisma.userPlugin.update({
          where: { id: chat.pluginId },
          data: { status: 'needs_auth' },
        }),
      'needs_auth',
    ],
    [
      'removed with its app',
      () => chat.prisma.userPlugin.deleteMany(),
      undefined,
    ],
  ])(
    'does not run a tool that was %s meanwhile',
    async (_w, change, outcome) => {
      const { model, row } = await waiting([['c1', 'save']]);
      await change();
      await chat.approve(row, { c1: true }).expect(200);
      expect(chat.fake.calls).toEqual([]);
      const { status, parts } = await chat.answer();
      expect(status).toBe('complete');
      const [call] = callsOf(parts);
      expect(call!.state).toBe('output-error');
      expect((call!.toolMetadata as { outcome?: string }).outcome).toBe(
        outcome,
      );
      expect(resultsOf(model, 1)[0]).toContain('nothing was done');
    },
  );

  it('does not run a call for the app when that was installed again', async () => {
    const { model, row } = await waiting([['c1', 'save']]);
    await chat.prisma.userPlugin.deleteMany();
    await chat.post('/plugins', { catalogId: 'alpha' }).expect(201);
    await chat.approve(row, { c1: true }).expect(200);
    // It could be another account there.
    expect(chat.fake.calls).toEqual([]);
    const [call] = callsOf((await chat.answer()).parts);
    expect(call!.state).toBe('output-error');
    expect(call!.toolMetadata).not.toHaveProperty('outcome');
    expect(resultsOf(model, 1)[0]).toContain('nothing was done');
  });

  describe('lets no write run on its own once the outcome of one is not known', () => {
    beforeEach(() => chat.setRule('send', 'auto').expect(200));

    it('when that was approved just now', async () => {
      const { model, row } = await waiting(
        [['c1', 'save', 'treo']],
        wants(['c2', 'send']),
        concludes(),
      );
      chat.someHang();
      await chat.approve(row, { c1: true }).expect(200);
      expect(chat.fake.calls.map((c) => c.name)).toEqual(['save']);
      expect(resultsOf(model, 2).at(-1)).toContain('nothing was done');
    });

    it('when that was before the approval', async () => {
      chat.someHang();
      const model = chat.useModel(
        steps(
          wants(['c1', 'send', 'treo']),
          wants(['c2', 'save']),
          wants(['c3', 'send']),
          concludes(),
        ),
      );
      await chat.ask().expect(200);
      await chat.approve(await chat.answer(), { c2: true }).expect(200);
      // What the user allows still runs.
      expect(chat.fake.calls.map((c) => c.name)).toEqual(['send', 'save']);
      expect(resultsOf(model, 3).at(-1)).toContain('nothing was done');
      expect((await chat.answer()).status).toBe('complete');
    });
  });

  describe('leaves the box as it was', () => {
    const expectUntouched = async (
      row: Awaited<ReturnType<ChatWithApps['answer']>>,
    ) => {
      expect(await chat.answer()).toEqual(row);
      expect(chat.fake.calls).toEqual([]);
    };

    it('when the quota is used up, until there is some again', async () => {
      const { row } = await waiting([['c1', 'save']]);
      const { userId } = chat;
      await chat.prisma.userModelLimit.create({
        data: { userId, modelId: MODEL, dailyTokens: 1 },
      });
      const res = await chat.approve(row, { c1: true }).expect(429);
      expect(res.body).toEqual({ code: 'QUOTA_EXCEEDED', modelIds: [MODEL] });
      await expectUntouched(row);
      await chat.prisma.userModelLimit.deleteMany();
      await chat.approve(row, { c1: true }).expect(200);
    });

    it('when the model is gone', async () => {
      const { row } = await waiting([['c1', 'save']]);
      vi.spyOn(chat.app.get(ModelCatalog), 'resolve').mockReturnValue(
        undefined as never,
      );
      const res = await chat.approve(row, { c1: true }).expect(400);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { modelId: 'MODEL_UNAVAILABLE' },
      });
      await expectUntouched(row);
    });

    it('when an admin switched the model off, until it is on again', async () => {
      const { row } = await waiting([['c1', 'save']]);
      await chat.prisma.disabledModel.create({ data: { modelId: MODEL } });
      const res = await chat.approve(row, { c1: true }).expect(400);
      expect(res.body.fields).toEqual({ modelId: 'MODEL_UNAVAILABLE' });
      await expectUntouched(row);
      await chat.prisma.disabledModel.deleteMany();
      await chat.approve(row, { c1: true }).expect(200);
    });

    it('when the decisions do not name every call once', async () => {
      const { row } = await waiting([
        ['c1', 'save'],
        ['c2', 'send'],
      ]);
      const one = { toolCallId: 'c1', approved: true };
      for (const decisions of [
        [one],
        [one, one],
        [one, { toolCallId: 'c9', approved: true }],
        [one, { ...one, toolCallId: 'c2' }, { ...one, toolCallId: 'c3' }],
      ]) {
        const body = { ...chat.approval(row, {}), decisions };
        const res = await chat.post('/chat/approvals', body).expect(400);
        expect(res.body).toEqual({
          code: 'VALIDATION_FAILED',
          fields: { decisions: 'REQUIRED' },
        });
      }
      await expectUntouched(row);
    });

    it('for somebody else, who only sees 404', async () => {
      const { row } = await waiting([['c1', 'save']]);
      const res = await chat
        .approve(row, { c1: true }, chat.otherCookie)
        .expect(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
      await expectUntouched(row);
    });
  });

  it('409 for a message that is not there', async () => {
    const { row } = await waiting([['c1', 'save']]);
    const res = await chat
      .approve({ id: randomUUID(), parts: row.parts }, { c1: true })
      .expect(409);
    expect(res.body).toEqual({ code: 'APPROVAL_GONE' });
  });

  it('can wait a second time in the same answer', async () => {
    const { model, id, row } = await waiting(
      [['c1', 'save', 'a']],
      wants(['c1', 'save', 'b']),
      concludes(),
    );
    await chat.approve(row, { c1: true }).expect(200);
    const half = await chat.answer();
    expect(half).toMatchObject({ id, status: 'waiting' });
    expect(callsOf(half.parts).map((c) => c.state)).toEqual([
      'output-available',
      'input-available',
    ]);
    // The first approval once more, late: it never saw this call.
    const replay = await chat.approve(row, { c1: true }).expect(409);
    expect(replay.body).toEqual({ code: 'APPROVAL_GONE' });
    expect(chat.fake.calls).toHaveLength(1);
    expect(await chat.answer()).toEqual(half);

    await chat.approve(half, { c1: true }).expect(200);
    expect(chat.fake.calls.map((c) => c.args)).toEqual([
      { q: 'a' },
      { q: 'b' },
    ]);
    expect(await chat.answer()).toMatchObject({ id, status: 'complete' });
    expectAnswered(model, 2);
    expect(await chat.counted()).toEqual({ turns: 1, requests: 3 });
  });

  it('sends no approved call over the limit of 16', async () => {
    const reads = (from: number, count: number) =>
      wants(
        ...Array.from(
          { length: count },
          (_, i) => [`r${from + i}`, 'search'] as [string, string],
        ),
      );
    const model = chat.useModel(
      steps(reads(0, 15), wants(['c1', 'save']), concludes()),
    );
    await chat.ask().expect(200);
    const { id, parts } = await chat.answer();
    // The engine never lets more wait than there is room for: put one more there.
    const last = callsOf(parts).at(-1)!;
    await chat.prisma.message.updateMany({
      where: { id },
      data: {
        parts: [
          ...(parts as object[]),
          { ...last, toolCallId: 'c2' },
        ] as object[],
      },
    });
    chat.fake.calls.length = 0;
    const row = await chat.answer();
    await chat.approve(row, { c1: true, c2: true }).expect(200);
    expect(chat.fake.calls).toHaveLength(1);
    expect(resultsOf(model, 2).at(-1)).toContain('limit of 16 tool calls');
  });

  it('says of a write that was running at a stop that nobody knows', async () => {
    const { model, row } = await waiting([
      ['c1', 'save'],
      ['c2', 'send'],
    ]);
    const running = gate();
    chat.toolsDo(() => {
      running.open();
      return new Promise(() => undefined);
    });
    await chat.leave(
      '/chat/approvals',
      chat.approval(row, { c1: true, c2: true }),
      running.opened,
    );
    await vi.waitFor(async () => {
      const { status, parts } = await chat.answer();
      const [first, second] = callsOf(parts);
      expect(status).toBe('stopped');
      expect(first!.toolMetadata).toMatchObject({ outcome: 'unknown' });
      // The one after it never left.
      expect(second!.toolMetadata).not.toHaveProperty('outcome');
    });
    expect(chat.fake.calls).toHaveLength(1);
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('says of a read that was running at a stop that it was stopped', async () => {
    await chat.setRule('search', 'ask').expect(200);
    const { row } = await waiting([['c1', 'search']]);
    const running = gate();
    chat.toolsDo(() => {
      running.open();
      return new Promise(() => undefined);
    });
    await chat.leave(
      '/chat/approvals',
      chat.approval(row, { c1: true }),
      running.opened,
    );
    await vi.waitFor(async () => {
      const [call] = callsOf((await chat.answer()).parts);
      expect(call).toMatchObject({ errorText: 'Stopped before it finished.' });
      expect(call!.toolMetadata).not.toHaveProperty('outcome');
    });
  });

  it('has one time limit for the calls and the rest of the answer', async () => {
    const { model, row } = await waiting([['c1', 'save']]);
    chat.app.get(ChatService).setTimeoutsForTests({ totalWithToolsMs: 200 });
    chat.toolsDo(() => new Promise(() => undefined));
    const res = await chat.approve(row, { c1: true }).expect(200);
    expect(res.text).toContain('"errorText":"PROVIDER_TIMEOUT"');
    const after = await chat.answer();
    expect(after).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
    expect(callsOf(after.parts)).toMatchObject([
      { toolMetadata: { outcome: 'unknown' } },
    ]);
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('runs no further call when the answer cannot be stored', async () => {
    const { model, row } = await waiting([
      ['c1', 'save'],
      ['c2', 'send'],
    ]);
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const spy = vi
      .spyOn(chat.app.get(ConversationsService), 'putAssistant')
      .mockRejectedValue(new Error('down'));
    const res = await chat.approve(row, { c1: true, c2: true }).expect(200);
    spy.mockRestore();
    expect(log).toHaveBeenCalledTimes(1);
    expect(res.text).toContain('"errorText":"INTERNAL"');
    expect(chat.fake.calls).toHaveLength(1);
    expect(model.doStreamCalls).toHaveLength(1);
    // What the claim left: both may have run.
    const after = await chat.answer();
    expect(after.status).toBe('stopped');
    expect(callsOf(after.parts)).toMatchObject([
      { toolMetadata: { outcome: 'unknown' } },
      { toolMetadata: { outcome: 'unknown' } },
    ]);
  });

  describe('going on without deciding', () => {
    const declined = {
      state: 'output-error',
      toolMetadata: { outcome: 'denied' },
    };

    it('declines what waits when a message is sent', async () => {
      const { model, row } = await waiting([['c1', 'save']]);
      await chat.next().expect(200);
      const [old] = await chat.answers();
      expect(old).toMatchObject({ id: row.id, status: 'complete' });
      expect(callsOf(old!.parts)).toMatchObject([declined]);
      expectAnswered(model, 1);
      const late = await chat.approve(row, { c1: true }).expect(409);
      expect(late.body).toEqual({ code: 'APPROVAL_GONE' });
      expect(chat.fake.calls).toEqual([]);
    });

    it('declines what waits when two models are compared', async () => {
      const { row } = await waiting([['c1', 'save']]);
      const a = steps(concludes('A.'));
      const b = steps(concludes('B.'));
      chat.useModel(a, b);
      await chat
        .post('/chat/compare', {
          conversationId: chat.conv,
          isNew: false,
          modelIds: [MODEL, OTHER_MODEL],
          message: chat.question(),
        })
        .expect(200);
      const [old] = await chat.answers();
      expect(old).toMatchObject({ id: row.id, status: 'complete' });
      expect(callsOf(old!.parts)).toMatchObject([declined]);
      for (const model of [a, b]) expectAnswered(model, 0);
    });

    it('keeps the box when the quota refuses the message or the comparison', async () => {
      const { row } = await waiting([['c1', 'save']]);
      const { userId } = chat;
      await chat.prisma.userModelLimit.create({
        data: { userId, modelId: MODEL, dailyTokens: 1 },
      });
      await chat.next().expect(429);
      await chat
        .post('/chat/compare', {
          conversationId: chat.conv,
          isNew: false,
          modelIds: [OTHER_MODEL, MODEL],
          message: chat.question(),
        })
        .expect(429);
      expect(await chat.answer()).toEqual(row);
    });

    it('keeps the box when the message is refused', async () => {
      const message = chat.question();
      chat.useModel(steps(wants(['c1', 'save'])));
      await chat.ask({ message }).expect(200);
      const row = await chat.answer();
      const res = await chat.next({ message }).expect(409);
      expect(res.body).toEqual({ code: 'CHAT_DUPLICATE' });
      expect(await chat.answer()).toEqual(row);
    });

    it('takes the answer away with an edit that knows it, not with one that does not', async () => {
      const message = chat.question();
      const model = chat.useModel(
        steps(wants(['c1', 'save']), concludes('Khác.')),
      );
      await chat.ask({ message }).expect(200);
      const row = await chat.answer();
      const res = await chat.edit(message.id, []).expect(409);
      expect(res.body).toEqual({ code: 'CONVERSATION_CHANGED' });
      expect(await chat.answer()).toEqual(row);
      await chat.edit(message.id, [row]).expect(200);
      expect((await chat.answer()).searchText).toBe('khac.');
      expectAnswered(model, 1);
    });
  });

  it('deletes nothing for a tab that saw the box before another one approved', async () => {
    const message = chat.question();
    chat.useModel(steps(wants(['c1', 'save']), concludes()));
    await chat.ask({ message }).expect(200);
    const box = await chat.answer();
    await chat.approve(box, { c1: true }).expect(200);
    const done = await chat.answer();
    for (const versions of [{}, undefined, chat.versionsOf([box])]) {
      const res = await chat
        .next({ replaceFrom: message.id, removes: [box.id], versions })
        .expect(409);
      expect(res.body).toEqual({ code: 'CONVERSATION_CHANGED' });
    }
    expect(await chat.answer()).toEqual(done);
    await chat.edit(message.id, [done]).expect(200);
    expect((await chat.answer()).id).not.toBe(done.id);
  });

  it('counts tokens but no turn when it is stopped while the model writes', async () => {
    const { row } = await waiting([['c1', 'save']]);
    const record = vi.spyOn(chat.app.get(UsageService), 'record');
    chat.useModel(
      new MockLanguageModelV4({
        doStream: async () => ({ stream: hanging(say('dở').slice(0, 2)) }),
      }),
    );
    await chat.leave('/chat/approvals', chat.approval(row, { c1: true }), (s) =>
      s.includes('text-delta'),
    );
    await vi.waitFor(async () => {
      expect(await chat.counted()).toEqual({ turns: 1, requests: 2 });
    });
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0]![0]).toMatchObject({
      turns: 0,
      usage: { requests: 1, charged: true },
    });
    expect(await chat.answer()).toMatchObject({
      id: row.id,
      status: 'stopped',
      searchText: 'do',
    });
  });

  it('goes on after a failure without repeating the write', async () => {
    const { row } = await waiting([['c1', 'save']], [error(500)]);
    await chat.approve(row, { c1: true }).expect(200);
    expect(await chat.answer()).toMatchObject({ id: row.id, status: 'error' });
    const model = chat.useModel(steps(concludes()));
    await chat
      .again({ ...chat.saw(await chat.answer()), continues: true })
      .expect(200);
    expect(await chat.answer()).toMatchObject({
      id: row.id,
      status: 'complete',
    });
    expect(resultsOf(model, 0)).toEqual(['ok']);
    expect(chat.fake.calls).toHaveLength(1);
  });
});
