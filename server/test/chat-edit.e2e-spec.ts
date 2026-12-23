import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ModelCatalog } from '../src/ai/model-catalog.service.js';
import { ConversationsService } from '../src/conversations/conversations.service.js';
import { createTestApp } from './utils/test-app.js';
import { resetDb } from './utils/db.js';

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
      await svc.saveAssistant(conv, {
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
        lastKnownId: 'a3',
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
  const ALL = ['u1', 'a1', 'u2', 'a2', 'u3', 'a3'];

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
    await edit({ replaceFrom: 'u1' }).expect(200);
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
      lastKnownId: undefined,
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

  describe('when the client does not know the newest message', () => {
    const conflict = { code: 'CONVERSATION_CHANGED' };
    const answerOf = (id: string, status: 'complete' | 'stopped' | 'error') =>
      svc.saveAssistant(conv, { id, text: 'dở', modelId: MODEL, status });

    it('409 and nothing deleted when messages were added elsewhere', async () => {
      await svc.saveUserMessage(conv, { id: 'u4', text: 'hỏi 4' });
      await answerOf('a4', 'complete');
      const res = await edit();
      expect(res.status).toBe(409);
      expect(res.body).toEqual(conflict);
      expect(await ids()).toEqual([...ALL, 'u4', 'a4']);
      // Up to date again, the same edit goes through.
      await edit({ lastKnownId: 'a4' }).expect(200);
    });

    it('409 when the last answer was regenerated elsewhere, or the id was never stored', async () => {
      await svc.replaceLastAssistant(conv, 'a3', {
        id: 'a3b',
        text: 'đáp khác',
        modelId: MODEL,
        status: 'complete',
      });
      for (const lastKnownId of ['a3', 'nope']) {
        const res = await edit({ lastKnownId });
        expect([res.status, res.body]).toEqual([409, conflict]);
      }
      expect(await ids()).toEqual([...ALL.slice(0, 5), 'a3b']);
    });

    it.each(['stopped', 'error'] as const)(
      'a cut-off answer (%s) to the last known message is no conflict: its id may never have arrived',
      async (status) => {
        await svc.saveUserMessage(conv, { id: 'u4', text: 'hỏi 4' });
        await answerOf('a4', status);
        await edit({ lastKnownId: 'u4' }).expect(200);
        expect((await ids()).slice(0, 3)).toEqual(['u1', 'a1', 'n1']);
      },
    );

    it('a complete answer the client never saw is a conflict', async () => {
      await svc.saveUserMessage(conv, { id: 'u4', text: 'hỏi 4' });
      await answerOf('a4', 'complete');
      const res = await edit({ lastKnownId: 'u4' });
      expect([res.status, res.body]).toEqual([409, conflict]);
    });

    it('400 without a usable lastKnownId, nothing deleted', async () => {
      for (const lastKnownId of [undefined, null, '', 7]) {
        const res = await edit({ lastKnownId });
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          code: 'VALIDATION_FAILED',
          fields: { lastKnownId: 'REQUIRED' },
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
