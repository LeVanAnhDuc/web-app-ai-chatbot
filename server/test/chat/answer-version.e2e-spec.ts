import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { UIMessage } from 'ai';
import { answerVersion, keptParts } from '@ai-chatbot/shared';
import { error, say, steps } from '../utils/answer-run.js';
import {
  callsOf,
  concludes,
  inBrowser,
  startChatWithApps,
  wants,
} from '../utils/chat-apps.js';
import type { ChatWithApps } from '../utils/chat-apps.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

/**
 * The browser says which state of an answer it saw by counting in its own copy, which
 * the SDK built from the stream; the server counts in the stored parts.
 */
describe.skipIf(!hasDb)('the version of an answer on both sides (e2e)', () => {
  let chat: ChatWithApps;

  beforeAll(async () => {
    chat = await startChatWithApps();
  });
  beforeEach(() => chat.reset());
  afterAll(() => chat.close());

  const expectSame = async (live: UIMessage, version: string) => {
    const row = await chat.answer();
    expect(live.id).toBe(row.id);
    expect(answerVersion(callsOnly(row.parts))).toBe(version);
    expect(answerVersion(live.parts)).toBe(version);
    expect(answerVersion((await chat.loaded()).parts)).toBe(version);
  };
  const callsOnly = (parts: unknown) => parts as UIMessage['parts'];
  const ask = async (...script: Parameters<typeof steps>) => {
    chat.useModel(steps(...script));
    return inBrowser((await chat.ask().expect(200)).text);
  };

  it('a normal answer', async () => {
    const live = await ask(
      wants(['c1', 'search'], ['c2', 'search']),
      wants(['c3', 'search']),
      concludes(),
    );
    await expectSame(live, '3');
  });

  it('an answer without tools', async () => {
    await expectSame(await ask(concludes()), '0');
  });

  it('an id twice in one step, of which the browser hears once', async () => {
    const live = await ask(
      wants(['c1', 'search', 'a'], ['c1', 'search', 'b']),
      concludes(),
    );
    expect(callsOf((await chat.answer()).parts)).toHaveLength(2);
    expect(callsOf(live.parts)).toHaveLength(1);
    await expectSame(live, '1');
  });

  it('an id again in a later step', async () => {
    const live = await ask(
      wants(['c1', 'search', 'a']),
      wants(['c1', 'search', 'b']),
      concludes(),
    );
    expect(callsOf(live.parts)).toHaveLength(2);
    await expectSame(live, '2');
  });

  it('a wait, and the end of it', async () => {
    const live = await ask(
      wants(['c0', 'search'], ['c1', 'save']),
      concludes(),
    );
    await expectSame(live, '2?');
    const res = await chat.approve(live, { c1: true }).expect(200);
    await expectSame(await inBrowser(res.text, live), '2');
  });

  it.each(['live', 'loaded'])(
    'an approved call whose id an earlier step used, from a %s message',
    async (from) => {
      let done = 0;
      chat.toolsDo(() => `result ${++done}`);
      const live = await ask(
        wants(['c1', 'search', 'a']),
        wants(['c1', 'save', 'b'], ['c2', 'send', 'c']),
        concludes(),
      );
      const seen = from === 'live' ? live : await chat.loaded();
      const res = await chat.approve(seen, { c1: true, c2: false }).expect(200);
      const after = await inBrowser(res.text, seen);
      // Each result is on its own call, the declined one too.
      expect(callsOf(after.parts)).toMatchObject([
        { toolName: 'alpha__search', input: { q: 'a' }, output: 'result 1' },
        { toolName: 'alpha__save', input: { q: 'b' }, output: 'result 2' },
        { toolName: 'alpha__send', state: 'output-error' },
      ]);
      await expectSame(after, '3');
    },
  );

  it('an answer that goes on', async () => {
    const live = await ask(wants(['c1', 'search']), [...say('dở'), error(500)]);
    await expectSame(live, '1');
    const kept = { ...live, parts: keptParts(live.parts) };
    chat.useModel(steps(wants(['c1', 'search']), concludes()));
    const res = await chat
      .again({ ...chat.saw(live), continues: true })
      .expect(200);
    await expectSame(await inBrowser(res.text, kept), '2');
  });

  it.each(['search', 'save'])('a stop while %s runs', async (tool) => {
    await chat.setRule(tool, 'auto').expect(200);
    chat.toolsDo(() => new Promise(() => undefined));
    chat.useModel(steps(wants(['c1', tool])));
    const seen = await chat.leave(
      '/chat',
      {
        conversationId: chat.conv,
        isNew: true,
        modelId: 'gemini-flash-lite',
        trigger: 'submit-message',
        message: chat.question(),
      },
      (text) =>
        text.includes('tool-input-available') && chat.fake.calls.length > 0,
    );
    await vi.waitFor(async () => {
      const { status, parts } = await chat.answer();
      expect(status).toBe('stopped');
      expect(callsOf(parts)[0]!.state).toBe('output-error');
    });
    await expectSame(await inBrowser(seen), '1');
  });
});
