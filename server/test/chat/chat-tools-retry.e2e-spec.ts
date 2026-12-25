import 'reflect-metadata';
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
import { MockLanguageModelV4 } from 'ai/test';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { McpClientService } from '../../src/modules/plugins/mcp-client.service.js';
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
  OTHER_MODEL,
  startChatWithApps,
  wants,
} from '../utils/chat-apps.js';
import type { ChatWithApps } from '../utils/chat-apps.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

describe.skipIf(!hasDb)('"Thử lại" and "Tạo lại" after tools (e2e)', () => {
  let chat: ChatWithApps;

  beforeAll(async () => {
    chat = await startChatWithApps();
  });
  beforeEach(() => chat.reset());
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => chat.close());

  const answered = async (...script: Parameters<typeof steps>) => {
    chat.useModel(steps(...script));
    await chat.ask().expect(200);
    return chat.answer();
  };
  const expectRefused = async (over: object, code: string) => {
    const before = await chat.answers();
    const model = chat.useModel(steps(concludes()));
    const res = await chat.again(over).expect(409);
    expect(res.body).toEqual({ code });
    expect(await chat.answers()).toEqual(before);
    expect(model.doStreamCalls).toHaveLength(0);
  };

  describe('writes that run on their own', () => {
    beforeEach(() => chat.setRule('save', 'auto').expect(200));

    it('are stored as not known before they leave', async () => {
      let during: unknown;
      chat.toolsDo(async () => {
        const row = await chat.answer();
        during = { status: row.status, call: callsOf(row.parts)[0] };
        return 'ok';
      });
      const row = await answered(wants(['c1', 'save']), concludes());
      expect(during).toMatchObject({
        status: 'stopped',
        call: { toolMetadata: { outcome: 'unknown' } },
      });
      // The end updates that very row.
      expect(row.status).toBe('complete');
      expect(callsOf(row.parts)).toMatchObject([{ state: 'output-available' }]);
      expect(await chat.counted()).toEqual({ turns: 1, requests: 2 });
    });

    it('do not leave when the answer cannot be stored', async () => {
      chat.useModel(steps(wants(['c1', 'save']), concludes()));
      vi.spyOn(
        chat.app.get(ConversationsService),
        'putAssistant',
      ).mockRejectedValueOnce(new Error('down'));
      const res = await chat.ask().expect(200);
      expect(res.text).toContain('"errorText":"INTERNAL"');
      expect(chat.fake.calls).toEqual([]);
      expect(await chat.answer()).toMatchObject({
        status: 'error',
        errorCode: 'INTERNAL',
      });
    });

    it('are not repeated when the model fails after one', async () => {
      const { id } = await answered(wants(['c1', 'save']), [error(500)]);
      expect(await chat.answer()).toMatchObject({ status: 'error' });
      const model = chat.useModel(steps(concludes()));
      await chat
        .again({ ...chat.saw(await chat.answer()), continues: true })
        .expect(200);
      expect(await chat.answer()).toMatchObject({ id, status: 'complete' });
      expect(resultsOf(model, 0)).toEqual(['ok']);
      expect(chat.fake.calls).toHaveLength(1);
      expect(await chat.counted()).toMatchObject({ turns: 2 });
    });

    it('are not repeated when the app did not answer in time', async () => {
      const mcp = chat.app.get(McpClientService) as { timeoutMs: number };
      const { timeoutMs } = mcp;
      mcp.timeoutMs = 300;
      chat.toolsDo(() => new Promise(() => undefined));
      const { parts } = await answered(wants(['c1', 'save']), [error(500)]);
      mcp.timeoutMs = timeoutMs;
      expect(callsOf(parts)).toMatchObject([
        { toolMetadata: { outcome: 'unknown' } },
      ]);
      const model = chat.useModel(steps(concludes()));
      await chat
        .again({ ...chat.saw(await chat.answer()), continues: true })
        .expect(200);
      expect(resultsOf(model, 0)[0]).toContain('not known whether');
      expect(chat.fake.calls).toHaveLength(1);
    });

    it('are not repeated by the model once the outcome of one is not known', async () => {
      await chat.setRule('send', 'auto').expect(200);
      chat.someHang();
      const model = chat.useModel(
        steps(
          wants(['c1', 'save', 'treo']),
          wants(['c2', 'save', 'treo']),
          wants(['c3', 'send']),
          wants(['c4', 'search']),
          concludes(),
        ),
      );
      await chat.ask().expect(200);
      // Reading, to find out what happened, still works.
      expect(chat.fake.calls.map((c) => c.name)).toEqual(['save', 'search']);
      const { status, parts } = await chat.answer();
      expect(status).toBe('complete');
      const calls = callsOf(parts);
      expect(calls[0]).toMatchObject({ toolMetadata: { outcome: 'unknown' } });
      for (const refused of [calls[1]!, calls[2]!]) {
        expect(refused.state).toBe('output-error');
        expect(refused.toolMetadata).not.toHaveProperty('outcome');
      }
      expect(resultsOf(model, 2).at(-1)).toContain('nothing was done');
    });

    it('ask when the answer goes on, and still after that is approved', async () => {
      const { id } = await answered(wants(['c1', 'search']), [error(500)]);
      const model = chat.useModel(
        steps(wants(['c2', 'save']), wants(['c3', 'save']), concludes()),
      );
      await chat
        .again({ ...chat.saw(await chat.answer()), continues: true })
        .expect(200);
      expect(await chat.answer()).toMatchObject({ id, status: 'waiting' });
      await chat.approve(await chat.answer(), { c2: true }).expect(200);
      expect(await chat.answer()).toMatchObject({ id, status: 'waiting' });
      expect(chat.fake.calls.map((c) => c.name)).toEqual(['search', 'save']);
      expect(model.doStreamCalls).toHaveLength(2);
    });

    it('run after an approval in an answer that was not written again', async () => {
      const { id } = await answered(
        wants(['c1', 'send']),
        wants(['c2', 'save']),
        concludes(),
      );
      await chat.approve(await chat.answer(), { c1: true }).expect(200);
      expect(chat.fake.calls.map((c) => c.name)).toEqual(['send', 'save']);
      expect(await chat.answer()).toMatchObject({ id, status: 'complete' });
    });

    it('ask when an answer is regenerated, which then takes the old one away', async () => {
      const old = await answered(concludes('cũ'));
      chat.useModel(steps(wants(['c1', 'save']), concludes('mới')));
      await chat.again({ ...chat.saw(old) }).expect(200);
      expect(chat.fake.calls).toEqual([]);
      const row = await chat.answer();
      expect(row.id).not.toBe(old.id);
      expect(row.status).toBe('waiting');
      await chat.approve(await chat.answer(), { c1: true }).expect(200);
      expect(await chat.answer()).toMatchObject({
        id: row.id,
        status: 'complete',
      });
      expect(chat.fake.calls).toHaveLength(1);
    });
  });

  describe('going on', () => {
    it('keeps the message and the steps, writes the text again, with the chosen model', async () => {
      const old = await answered(wants(['c1', 'search']), [
        ...say('dở dang'),
        error(500),
      ]);
      expect(old).toMatchObject({ status: 'error' });
      const other = steps(concludes('Đủ.'));
      chat.useModel(steps(concludes()), other);
      const res = await chat
        .again({ ...chat.saw(old), continues: true, modelId: OTHER_MODEL })
        .expect(200);
      expect(chunksOf(res.text)[0]).toMatchObject({
        type: 'start',
        messageId: old.id,
      });
      expect(await chat.answer()).toMatchObject({
        id: old.id,
        seq: old.seq,
        status: 'complete',
        errorCode: null,
        modelId: OTHER_MODEL,
        searchText: 'du.',
      });
      expect(promptOf(other, 0).map((m) => m.role)).toEqual([
        'system',
        'user',
        'assistant',
        'tool',
      ]);
      expect(chat.fake.calls).toHaveLength(1);
    });

    it('keeps the steps when it fails once more', async () => {
      const { id } = await answered(wants(['c1', 'search']), [error(500)]);
      chat.useModel(steps([error(429)]));
      await chat
        .again({ ...chat.saw(await chat.answer()), continues: true })
        .expect(200);
      const row = await chat.answer();
      expect(row).toMatchObject({ id, status: 'error' });
      expect(callsOf(row.parts)).toHaveLength(1);
    });

    it('leaves the row as it was when it adds nothing', async () => {
      const old = await answered(wants(['c1', 'search']), [
        ...say('dở dang'),
        error(500),
      ]);
      const again = {
        ...chat.saw(old),
        continues: true,
        modelId: OTHER_MODEL,
      };
      const refusing = steps([error(429)]);
      chat.useModel(refusing, refusing);
      await chat.again(again).expect(200);
      expect(await chat.answer()).toEqual(old);

      const silent = new MockLanguageModelV4({
        doStream: async () => ({ stream: hanging([]) }),
      });
      chat.useModel(silent, silent);
      await chat.leave(
        '/chat',
        {
          conversationId: chat.conv,
          isNew: false,
          trigger: 'regenerate-message',
          ...again,
        },
        vi.waitFor(() => expect(silent.doStreamCalls).toHaveLength(1)),
      );
      // Counted after it would have been stored.
      await vi.waitFor(async () =>
        expect(
          await chat.prisma.usageDaily.findMany({
            where: { modelId: OTHER_MODEL },
          }),
        ).toHaveLength(1),
      );
      expect(await chat.answer()).toEqual(old);
    });

    it('is refused for an answer that is complete, waits or has no steps', async () => {
      const done = await answered(wants(['c1', 'search']), concludes());
      await expectRefused(
        { ...chat.saw(done), continues: true },
        'CONVERSATION_CHANGED',
      );
      await chat.reset();
      const waits = await answered(wants(['c1', 'save']));
      await expectRefused(
        { ...chat.saw(waits), continues: true },
        'CONVERSATION_CHANGED',
      );
      await chat.reset();
      const plain = await answered([error(500)]);
      await expectRefused(
        { ...chat.saw(plain), continues: true },
        'CONVERSATION_CHANGED',
      );
    });
  });

  describe('regenerating', () => {
    it.each([
      ['no answerId', {}],
      ['another answerId', { answerId: 'other' }],
    ])('is refused with %s when tools were used', async (_what, over) => {
      await answered(wants(['c1', 'search']), concludes());
      await expectRefused(over, 'CONVERSATION_CHANGED');
      await expectRefused({ ...over, continues: true }, 'CONVERSATION_CHANGED');
    });

    it('is refused for a tab that saw less of the answer', async () => {
      const old = await answered(wants(['c1', 'search']), [error(500)]);
      chat.useModel(steps(wants(['c2', 'save']), concludes()));
      const again = { ...chat.saw(old), continues: true };
      await chat.again(again).expect(200);
      expect(await chat.answer()).toMatchObject({ status: 'waiting' });
      // The same id, but now with a box that this tab never saw.
      await expectRefused(chat.saw(old), 'CONVERSATION_CHANGED');
      await expectRefused({ answerId: old.id }, 'CONVERSATION_CHANGED');
      await expectRefused(again, 'CONVERSATION_CHANGED');
    });

    it('is refused after a write, however the answer ended', async () => {
      await chat.setRule('save', 'auto').expect(200);
      for (const end of [concludes(), [error(500)]]) {
        const row = await answered(wants(['c1', 'save']), end);
        await expectRefused(chat.saw(row), 'ANSWER_HAS_WRITES');
        await chat.reset();
        await chat.setRule('save', 'auto').expect(200);
      }
    });

    it('keeps a waiting answer until a new one is there', async () => {
      const old = await answered(wants(['c1', 'save']));
      chat.useModel(steps([error(500)]));
      await chat.again({ ...chat.saw(old) }).expect(200);
      expect(await chat.answer()).toEqual(old);
      const model = chat.useModel(steps(concludes('mới')));
      await chat.again({ ...chat.saw(old) }).expect(200);
      expect((await chat.answer()).searchText).toBe('moi');
      expect(promptOf(model, 0).map((m) => m.role)).toEqual(['system', 'user']);
      expect(chat.fake.calls).toEqual([]);
    });

    it('keeps the old answer when the new one only read and then failed', async () => {
      const old = await answered(concludes('cũ'));
      chat.useModel(steps(wants(['c1', 'search']), [error(500)]));
      await chat.again({ ...chat.saw(old) }).expect(200);
      expect(await chat.answer()).toEqual(old);
    });

    it('stores a failed answer with steps when the question had none', async () => {
      await answered(concludes());
      await chat.prisma.message.deleteMany({ where: { role: 'assistant' } });
      chat.useModel(steps(wants(['c1', 'search']), [error(500)]));
      await chat.again().expect(200);
      expect(await chat.answer()).toMatchObject({ status: 'error' });
    });
  });

  it.each(['error', 'stopped'] as const)(
    'gives the steps of an answer that ended as %s to the next turn',
    async (status) => {
      const { id } = await answered(wants(['c1', 'search']), [error(500)]);
      await chat.prisma.message.updateMany({
        where: { id },
        data: { status, errorCode: null },
      });
      const model = chat.useModel(steps(concludes()));
      await chat.next().expect(200);
      expect(resultsOf(model, 0)).toEqual(['ok']);
    },
  );
});
