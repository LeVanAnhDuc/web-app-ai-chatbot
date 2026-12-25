import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';

function textModel(parts: string[], delayMs: number | null = null) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't' },
          ...parts.map((delta) => ({
            type: 'text-delta' as const,
            id: 't',
            delta,
          })),
          { type: 'text-end' as const, id: 't' },
        ],
        initialDelayInMs: null,
        chunkDelayInMs: delayMs,
      }),
    }),
  });
}

async function register(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}

describe.skipIf(!hasDb)('POST /api/chat with replaceFrom (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: ConversationsService;
  let cookieA: string;
  let cookieB: string;
  let userAId: string;
  let conv: string;

  const useModel = (model: MockLanguageModelV4) =>
    app.get(ModelCatalog).overrideForTests({ [MODEL]: model });

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    svc = app.get(ConversationsService);
    await resetDb(prisma);
    cookieA = await register(app, 'edit-a@example.com');
    cookieB = await register(app, 'edit-b@example.com');
    userAId = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'edit-a@example.com' },
      })
    ).id;
  });

  /** u1 a1 u2 a2 u3 a3, texts "hỏi 1", "đáp 1"... */
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    conv = randomUUID();
    await svc.createWithFirstMessage(userAId, conv, 'Tên cũ', {
      id: 'u1',
      text: 'hỏi 1',
    });
    for (let i = 1; i <= 3; i++) {
      if (i > 1) {
        await svc.saveUserMessage(conv, { id: `u${i}`, text: `hỏi ${i}` });
      }
      await svc.putAssistant(conv, {
        id: `a${i}`,
        text: `đáp ${i}`,
        modelId: MODEL,
        status: 'complete',
      });
    }
    useModel(textModel(['câu mới']));
  });
  afterAll(async () => {
    await app.close();
  });

  const ALL = ['u1', 'a1', 'u2', 'a2', 'u3', 'a3'];
  /** What follows u2, the message these tests edit. */
  const LATER = ['a2', 'u3', 'a3'];
  const edit = (over: Record<string, unknown> = {}, cookie = cookieA) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send({
        conversationId: conv,
        isNew: false,
        modelId: MODEL,
        trigger: 'submit-message',
        replaceFrom: 'u2',
        removes: LATER,
        message: {
          id: 'n1',
          role: 'user',
          parts: [{ type: 'text', text: 'hỏi 2 đã sửa' }],
        },
        ...over,
      });
  const rows = () =>
    prisma.message.findMany({
      where: { conversationId: conv },
      orderBy: { seq: 'asc' },
    });
  const ids = async () => (await rows()).map((r) => r.id);

  it('drops the edited message and everything after it, then answers the new one', async () => {
    const model = textModel(['câu mới']);
    useModel(model);
    await edit().expect(200);

    const stored = await rows();
    expect(stored.map((r) => r.id).slice(0, 3)).toEqual(['u1', 'a1', 'n1']);
    expect(stored).toHaveLength(4);
    // Search finds the edited text (invariant 17).
    expect(stored[2]!.searchText).toBe('hoi 2 da sua');
    expect(stored[3]!.searchText).toBe('cau moi');
    expect(stored[3]).toMatchObject({ role: 'assistant', status: 'complete' });

    const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
    expect(prompt).toContain('hỏi 1');
    expect(prompt).toContain('hỏi 2 đã sửa');
    for (const gone of ['"hỏi 2"', 'đáp 2', 'hỏi 3', 'đáp 3']) {
      expect(prompt).not.toContain(gone);
    }
  });

  it('can edit the first message and keeps the title', async () => {
    await edit({ replaceFrom: 'u1', removes: ALL.slice(1) }).expect(200);
    const stored = await rows();
    expect(stored).toHaveLength(2);
    expect(stored[0]!.id).toBe('n1');
    const conversation = await prisma.conversation.findUniqueOrThrow({
      where: { id: conv },
    });
    expect(conversation.title).toBe('Tên cũ');
  });

  it('400 and nothing deleted when the target is an assistant message', async () => {
    const res = await edit({ replaceFrom: 'a2' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(await ids()).toEqual(ALL);
  });

  it('400 and nothing deleted for an unknown model', async () => {
    const res = await edit({ modelId: 'no-such-model' });
    expect(res.status).toBe(400);
    expect(await ids()).toEqual(ALL);
  });

  it('409 and nothing deleted while the conversation is answering', async () => {
    useModel(
      textModel(
        Array.from({ length: 40 }, () => 'x '),
        20,
      ),
    );
    const running = edit({
      replaceFrom: undefined,
      removes: undefined,
      message: {
        id: 'u4',
        role: 'user',
        parts: [{ type: 'text', text: 'hỏi 4' }],
      },
    }).then((r) => r);
    await new Promise((r) => setTimeout(r, 250));
    const res = await edit();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'CHAT_BUSY' });
    await running;
    expect((await ids()).slice(0, 7)).toEqual([...ALL, 'u4']);
  });

  it('a retry after the edit was stored but never answered answers it once', async () => {
    expect(
      await svc.replaceFromMessage(conv, 'u2', {
        id: 'n1',
        text: 'hỏi 2 đã sửa',
      }),
    ).toBe('replaced');
    await edit().expect(200);
    const stored = await rows();
    expect(stored.map((r) => r.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(stored.filter((r) => r.id === 'n1')).toHaveLength(1);
  });

  it('a retry after the answer is CHAT_DUPLICATE', async () => {
    await edit().expect(200);
    const before = await ids();
    const res = await edit();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'CHAT_DUPLICATE' });
    expect(await ids()).toEqual(before);
  });

  it('404 when neither the target nor the new message exists', async () => {
    const res = await edit({ replaceFrom: 'nope' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
    expect(await ids()).toEqual(ALL);
  });

  it('rolls the deletion back when the new id is already taken by an earlier message', async () => {
    const res = await edit({
      message: {
        id: 'u1',
        role: 'user',
        parts: [{ type: 'text', text: 'trùng id' }],
      },
    });
    expect(res.status).toBe(409);
    expect(await ids()).toEqual(ALL);
  });

  describe('when the client does not know every message it would delete', () => {
    const conflict = { code: 'CONVERSATION_CHANGED' };
    const ask = (id: string) => svc.saveUserMessage(conv, { id, text: id });
    const answerOf = (id: string, status: 'complete' | 'stopped' | 'error') =>
      svc.putAssistant(conv, { id, text: 'dở', modelId: MODEL, status });
    const expectConflict = async (removes: string[]) => {
      const before = await ids();
      const res = await edit({ removes });
      expect([res.status, res.body]).toEqual([409, conflict]);
      expect(await ids()).toEqual(before);
    };

    it('409 and nothing deleted when messages were added elsewhere', async () => {
      await ask('u4');
      await answerOf('a4', 'complete');
      await expectConflict(LATER);
      // Up to date again, the same edit goes through.
      await edit({ removes: [...LATER, 'u4', 'a4'] }).expect(200);
      expect((await ids()).slice(0, 3)).toEqual(['u1', 'a1', 'n1']);
    });

    it('409 when the unseen messages sit before ones it does know', async () => {
      await ask('u4');
      await answerOf('a4', 'complete');
      await ask('u5');
      await answerOf('a5', 'complete');
      await expectConflict([...LATER, 'u5', 'a5']);
    });

    it('409 when an answer was regenerated elsewhere', async () => {
      await svc.putAssistant(
        conv,
        {
          id: 'a3b',
          text: 'đáp khác',
          modelId: MODEL,
          status: 'complete',
        },
        'a3',
      );
      await expectConflict(LATER);
    });

    it('ignores ids the server does not have', async () => {
      await edit({ removes: ['lost', ...LATER, 'gone'] }).expect(200);
      expect((await ids()).slice(0, 3)).toEqual(['u1', 'a1', 'n1']);
    });

    it.each(['stopped', 'error'] as const)(
      'one cut-off answer (%s) to a known message is no conflict: its id may never have arrived',
      async (status) => {
        await ask('u4');
        await answerOf('a4', status);
        await edit({ removes: [...LATER, 'u4'] }).expect(200);
        expect((await ids()).slice(0, 3)).toEqual(['u1', 'a1', 'n1']);
      },
    );

    it('nor is a cut-off answer to the edited message itself', async () => {
      await ask('u4');
      await answerOf('a4', 'stopped');
      await edit({ replaceFrom: 'u4', removes: [] }).expect(200);
      expect((await ids()).slice(0, 7)).toEqual([...ALL, 'n1']);
    });

    it('409 for a cut-off answer to an unseen message, a complete one, or two of them', async () => {
      await ask('u4');
      await answerOf('a4', 'stopped');
      await expectConflict(LATER);
      await ask('u5');
      await answerOf('a5', 'stopped');
      await expectConflict([...LATER, 'u4', 'u5']);
      await ask('u6');
      await answerOf('a6', 'complete');
      await expectConflict([...LATER, 'u4', 'a4', 'u5', 'a5', 'u6']);
    });

    it('accepts the list of a very long conversation', async () => {
      const many: string[] = Array.from({ length: 10_000 }, () => randomUUID());
      many.splice(0, LATER.length, ...LATER);
      await edit({
        removes: many,
        versions: Object.fromEntries(many.map((id) => [id, '12?'])),
        message: {
          id: 'n1',
          role: 'user',
          parts: [{ type: 'text', text: 'ế'.repeat(20_000) }],
        },
      }).expect(200);
    });

    it('400 for versions of no use, nothing deleted', async () => {
      const before = await ids();
      for (const versions of [
        'a3',
        ['1'],
        { a3: 1 },
        { a3: 'x' },
        { '': '1' },
        Object.fromEntries(
          Array.from({ length: 10_001 }, (_, i) => [`m${i}`, '1']),
        ),
      ]) {
        const res = await edit({ removes: LATER, versions });
        expect(res.status).toBe(400);
        expect(res.body.fields).toEqual({ versions: 'REQUIRED' });
      }
      expect(await ids()).toEqual(before);
    });

    it('400 without a usable list, nothing deleted', async () => {
      for (const removes of [
        undefined,
        null,
        'a3',
        [7],
        [''],
        ['a\u0000b'],
        Array.from({ length: 10_001 }, (_, i) => `m${i}`),
      ]) {
        const res = await edit({ removes });
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          code: 'VALIDATION_FAILED',
          fields: { removes: 'REQUIRED' },
        });
      }
      expect(await ids()).toEqual(ALL);
    });
  });

  it('keeps the new message and the deletion when the provider fails', async () => {
    useModel(
      new MockLanguageModelV4({
        doStream: async () => {
          throw new APICallError({
            message: 'quota',
            url: 'https://provider.example/v1',
            requestBodyValues: {},
            statusCode: 429,
          });
        },
      }),
    );
    await edit().expect(200);
    const stored = await rows();
    expect(stored.map((r) => r.id).slice(0, 3)).toEqual(['u1', 'a1', 'n1']);
    expect(stored[3]).toMatchObject({ status: 'error' });
    expect(stored).toHaveLength(4);
  });

  it("404 on another user's conversation, nothing deleted", async () => {
    const res = await edit({}, cookieB);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
    expect(await ids()).toEqual(ALL);
  });

  it('400 with isNew, with a regenerate, and for an id that is the message itself or malformed', async () => {
    for (const over of [
      { isNew: true },
      { trigger: 'regenerate-message', message: undefined },
      { replaceFrom: 'n1' },
      { replaceFrom: 'a\u0000b' },
      { replaceFrom: 7 },
    ]) {
      const res = await edit(over);
      expect([over, res.status]).toEqual([over, 400]);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { replaceFrom: 'REQUIRED' },
      });
    }
    expect(await ids()).toEqual(ALL);
  });
});
