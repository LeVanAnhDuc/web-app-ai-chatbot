import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import type { StoredAssistant } from '../../src/modules/conversations/conversations.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
const OTHER = 'nemotron-lightning';

function textModel(text: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          { type: 'text-delta' as const, id: 't1', delta: text },
          { type: 'text-end' as const, id: 't1' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: undefined },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 1, text: 1, reasoning: undefined },
            },
          },
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });
}

interface Page {
  messages: { id: string; metadata?: Record<string, unknown> }[];
  olderCursor: string | null;
}

describe.skipIf(!hasDb)('stored answer pairs (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: ConversationsService;
  let cookie: string;
  let userId: string;
  let conv: string;

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    svc = app.get(ConversationsService);
    await resetDb(prisma);
    cookie = await registerUser(app, 'pair@example.com');
    userId = (await prisma.user.findFirstOrThrow()).id;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    conv = randomUUID();
    await svc.createWithFirstMessage(userId, conv, 'Tên', {
      id: 'u1',
      text: 'hỏi một',
    });
  });
  afterAll(async () => {
    await app.close();
  });

  const answer = (
    id: string,
    text: string,
    over: Partial<StoredAssistant> = {},
  ): StoredAssistant => ({
    id,
    text,
    modelId: MODEL,
    status: 'complete',
    ...over,
  });
  /** Stores the pair "l", "r" and returns its compare id. */
  const savePair = async (l = 'l', r = 'r') => {
    const compareId = randomUUID();
    await svc.savePair(conv, compareId, [
      answer(l, 'bên trái chanh'),
      answer(r, 'bên phải quýt', { modelId: OTHER }),
    ]);
    return compareId;
  };
  const rows = () =>
    prisma.message.findMany({
      where: { conversationId: conv },
      orderBy: { seq: 'asc' },
    });
  const ids = async () => (await rows()).map((r) => r.id);
  const get = async (path: string) =>
    (
      await request(app.getHttpServer())
        .get(`/api${path}`)
        .set('Cookie', cookie)
        .expect(200)
    ).body as Page & { items: { messageId?: string }[] };
  const chat = (over: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send({
        conversationId: conv,
        isNew: false,
        modelId: MODEL,
        trigger: 'submit-message',
        ...over,
      });
  const useModel = (text: string) => {
    const model = textModel(text);
    app.get(ModelCatalog).overrideForTests({ [MODEL]: model });
    return model;
  };

  it('a waiting pair is shown, but is no context, no search hit and no last message', async () => {
    const compareId = await savePair();
    const { messages } = await get(`/conversations/${conv}`);
    expect(messages.map((m) => m.id)).toEqual(['u1', 'l', 'r']);
    expect(messages[1]!.metadata).toEqual({
      modelId: MODEL,
      status: 'complete',
      compare: { id: compareId, picked: null },
    });
    expect(messages[2]!.metadata).toMatchObject({
      modelId: OTHER,
      compare: { id: compareId, picked: null },
    });
    expect(await svc.pendingCompare(conv)).toBe(compareId);

    expect((await svc.loadContext(conv)).map((m) => m.id)).toEqual(['u1']);
    expect((await svc.lastMessage(conv))?.id).toBe('u1');
    expect((await get('/search?q=chanh')).items).toEqual([]);
    expect((await rows()).map((r) => r.searchText)).toEqual([
      'hoi mot',
      '',
      '',
    ]);
  });

  it('after a pick only the picked answer counts, and is found', async () => {
    const compareId = await savePair();
    await svc.pickAnswer(userId, conv, compareId, 'l');
    expect(await svc.pendingCompare(conv)).toBeNull();
    expect((await svc.loadContext(conv)).map((m) => m.id)).toEqual(['u1', 'l']);
    // The unpicked one was written last, and still is not the last message.
    expect((await svc.lastMessage(conv))?.id).toBe('l');
    expect((await rows()).map((r) => r.searchText)).toEqual([
      'hoi mot',
      'ben trai chanh',
      '',
    ]);
    const hits = (await get('/search?q=chanh')).items;
    expect(hits.map((h) => h.messageId)).toEqual(['l']);
    expect((await get('/search?q=quyt')).items).toEqual([]);
    const { messages } = await get(`/conversations/${conv}`);
    expect(messages.map((m) => m.metadata?.compare)).toEqual([
      undefined,
      { id: compareId, picked: true },
      { id: compareId, picked: false },
    ]);
  });

  it('unpicked answers take no room in the context limit and leave normal ones alone', async () => {
    await svc.saveAssistant(conv, answer('a1', 'đáp'));
    await svc.saveUserMessage(conv, { id: 'u2', text: 'hỏi hai' });
    await savePair();
    expect((await svc.loadContext(conv)).map((m) => m.id)).toEqual([
      'u1',
      'a1',
      'u2',
    ]);
  });

  describe('pages', () => {
    // u1 | l r | u2 a2
    let compareId: string;
    beforeEach(async () => {
      compareId = await savePair();
      await svc.pickAnswer(userId, conv, compareId, 'r');
      await svc.saveUserMessage(conv, { id: 'u2', text: 'hỏi hai' });
      await svc.saveAssistant(conv, answer('a2', 'đáp hai'));
    });

    it.each([
      [1, [['a2'], ['u2'], ['l', 'r'], ['u1']]],
      [2, [['u2', 'a2'], ['l', 'r'], ['u1']]],
      [3, [['l', 'r', 'u2', 'a2'], ['u1']]],
      [4, [['l', 'r', 'u2', 'a2'], ['u1']]],
      [5, [['u1', 'l', 'r', 'u2', 'a2']]],
    ])('of %i messages never split a pair', async (limit, expected) => {
      const pages: string[][] = [];
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ limit: String(limit) });
        if (cursor) query.set('cursor', cursor);
        const page = await get(`/conversations/${conv}/messages?${query}`);
        pages.push(page.messages.map((m) => m.id));
        cursor = page.olderCursor;
      } while (cursor);
      expect(pages).toEqual(expected);
    });

    it('around the second answer starts with the first one', async () => {
      const page = await get(`/conversations/${conv}?around=r`);
      expect(page.messages.map((m) => m.id)).toEqual([
        'u1',
        'l',
        'r',
        'u2',
        'a2',
      ]);
    });

    it('around never splits a pair at its older end', async () => {
      // Ten messages before the target: the tenth is the pair's second answer.
      for (let i = 3; i <= 10; i++) {
        await svc.saveUserMessage(conv, { id: `u${i}`, text: `hỏi ${i}` });
      }
      const page = await get(`/conversations/${conv}?around=u10`);
      expect(page.messages[0]!.id).toBe('l');
      expect(page.olderCursor).not.toBeNull();
      const query = new URLSearchParams({ cursor: page.olderCursor! });
      const older = await get(`/conversations/${conv}/messages?${query}`);
      expect(older.messages.map((m) => m.id)).toEqual(['u1']);
    });
  });

  it('regenerate on the picked answer replaces the whole pair by one normal answer', async () => {
    const compareId = await savePair();
    await svc.pickAnswer(userId, conv, compareId, 'l');
    const model = useModel('câu mới');
    await chat({ trigger: 'regenerate-message' }).expect(200);
    const stored = await rows();
    expect(stored).toHaveLength(2);
    expect(stored[1]).toMatchObject({ compareId: null, picked: null });
    expect(stored[1]!.searchText).toBe('cau moi');
    const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
    expect(prompt).not.toContain('chanh');
    expect(prompt).not.toContain('quýt');
  });

  describe('editing the message before a pair', () => {
    const edit = (removes: string[]) =>
      chat({
        replaceFrom: 'u1',
        removes,
        message: {
          id: 'n1',
          role: 'user',
          parts: [{ type: 'text', text: 'hỏi lại' }],
        },
      });

    it('removes the pair, also a waiting one', async () => {
      await savePair();
      useModel('câu mới');
      await edit(['l', 'r']).expect(200);
      const stored = await rows();
      expect(stored).toHaveLength(2);
      expect(stored[0]!.id).toBe('n1');
      expect(await svc.pendingCompare(conv)).toBeNull();
    });

    it.each([[[]], [['l']], [['r']]])(
      '409 and nothing deleted when the client lists only %j',
      async (removes) => {
        const compareId = randomUUID();
        // Stopped or failed answers too: neither is the one lost answer of a plain turn.
        await svc.savePair(conv, compareId, [
          answer('l', 'dở', { status: 'stopped' }),
          answer('r', '', {
            status: 'error',
            errorCode: 'PROVIDER_TIMEOUT',
          }),
        ]);
        const res = await edit(removes);
        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 'CONVERSATION_CHANGED' });
        expect(await ids()).toEqual(['u1', 'l', 'r']);
      },
    );
  });
});
