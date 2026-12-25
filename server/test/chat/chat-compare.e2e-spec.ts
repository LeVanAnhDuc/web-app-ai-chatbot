import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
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
import request from 'supertest';
import { Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { CompareEvent } from '@ai-chatbot/shared';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { ChatService } from '../../src/modules/chat/chat.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const A = 'gemini-flash-lite';
const B = 'nemotron-lightning';

/** Streams `parts` as text, `delayMs` apart. */
function textModel(parts: string[], delayMs: number | null = null) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          ...parts.map((delta) => ({
            type: 'text-delta' as const,
            id: 't1',
            delta,
          })),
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
        chunkDelayInMs: delayMs,
      }),
    }),
  });
}
const SLOW_PARTS = Array.from({ length: 50 }, (_, i) => `c${i} `);
const slowModel = () => textModel(SLOW_PARTS, 20);

function rateModel() {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw new APICallError({
        message: 'Quota exceeded for secret-project-123',
        url: 'https://provider.example/v1',
        requestBodyValues: {},
        statusCode: 429,
      });
    },
  });
}

/** Never emits anything and never ends. */
const silentModel = () =>
  new MockLanguageModelV4({ doStream: () => new Promise(() => undefined) });

function events(body: string): CompareEvent[] {
  return body
    .split('\n\n')
    .filter((block) => block !== '')
    .map((block) => {
      expect(block.startsWith('data: ')).toBe(true);
      return JSON.parse(block.slice(6)) as CompareEvent;
    });
}

function textOfSide(list: CompareEvent[], side: 0 | 1): string {
  return list
    .map((e) => (e.type === 'delta' && e.side === side ? e.text : ''))
    .join('');
}

describe.skipIf(!hasDb)('POST /api/chat/compare (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: ConversationsService;
  let cookieA: string;
  let cookieB: string;
  let port: number;
  let conv: string;

  const useModels = (a: MockLanguageModelV4, b: MockLanguageModelV4) =>
    app.get(ModelCatalog).overrideForTests({ [A]: a, [B]: b });
  const userMessage = (text = 'Câu hỏi', id: string = randomUUID()) => ({
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text }],
  });
  const compareBody = (over: Record<string, unknown> = {}) => ({
    conversationId: conv,
    isNew: true,
    modelIds: [A, B],
    message: userMessage(),
    ...over,
  });
  const compare = (over: Record<string, unknown> = {}, cookie = cookieA) =>
    request(app.getHttpServer())
      .post('/api/chat/compare')
      .set('Cookie', cookie)
      .send(compareBody(over));
  const chat = (over: Record<string, unknown> = {}) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookieA)
      .send({
        conversationId: conv,
        isNew: false,
        modelId: A,
        trigger: 'submit-message',
        message: userMessage(),
        ...over,
      });
  const rows = () =>
    prisma.message.findMany({
      where: { conversationId: conv },
      orderBy: { seq: 'asc' },
    });
  const textOfRow = (row: { parts: unknown }) =>
    (row.parts as { text: string }[]).map((p) => p.text).join('');
  /** Sends over a real socket and hangs up as soon as `until` accepts what came so far. */
  const hangUp = (until: (seen: string) => boolean) =>
    new Promise<void>((resolve, reject) => {
      const body = JSON.stringify(compareBody());
      const req = http.request(
        {
          port,
          method: 'POST',
          path: '/api/chat/compare',
          headers: {
            cookie: cookieA,
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
          },
        },
        (res) => {
          let seen = '';
          res.on('data', (buf: Buffer) => {
            seen += buf.toString();
            if (until(seen)) {
              req.destroy();
              resolve();
            }
          });
          res.on('error', () => undefined);
        },
      );
      req.on('error', () => undefined);
      req.end(body);
      setTimeout(() => reject(new Error('no stream data')), 4000);
    });
  const answersStored = () =>
    vi.waitFor(
      async () => {
        const found = (await rows()).filter((r) => r.role === 'assistant');
        expect(found).toHaveLength(2);
        return found;
      },
      { timeout: 3000, interval: 50 },
    );

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    svc = app.get(ConversationsService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'cmp-a@example.com');
    cookieB = await registerUser(app, 'cmp-b@example.com');
    const server = app.getHttpServer() as http.Server;
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.skill.deleteMany();
    await prisma.user.updateMany({ data: { instructions: '' } });
    conv = randomUUID();
    useModels(textModel(['Xin', ' chào']), textModel(['Chào', ' bạn']));
  });
  afterEach(() => {
    app.get(ChatService).setTimeoutsForTests(undefined);
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await app.close();
  });

  it('401 without the cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/chat/compare')
      .send({});
    expect(res.status).toBe(401);
  });

  it('streams both answers, labelled, and stores them as a waiting pair', async () => {
    const res = await compare({ message: userMessage('  Hỏi gì đó ') }).expect(
      200,
    );
    expect(res.headers['content-type']).toContain('text/event-stream');
    const list = events(res.text);

    const [start] = list;
    if (start?.type !== 'start') throw new Error('no start event');
    expect(start.sides.map((s) => s.modelId)).toEqual([A, B]);
    expect(list.filter((e) => e.type === 'start')).toHaveLength(1);
    expect(textOfSide(list, 0)).toBe('Xin chào');
    expect(textOfSide(list, 1)).toBe('Chào bạn');
    for (const side of [0, 1] as const) {
      const end = list.findIndex((e) => e.type === 'end' && e.side === side);
      expect(list[end]).toEqual({ type: 'end', side, status: 'complete' });
      expect(
        list.slice(end + 1).some((e) => e.type === 'delta' && e.side === side),
      ).toBe(false);
    }
    expect(list.at(-1)).toEqual({ type: 'done' });
    expect(list.filter((e) => e.type === 'done')).toHaveLength(1);

    const stored = await rows();
    expect(stored.map((r) => r.role)).toEqual([
      'user',
      'assistant',
      'assistant',
    ]);
    expect(stored.map(textOfRow)).toEqual([
      'Hỏi gì đó',
      'Xin chào',
      'Chào bạn',
    ]);
    for (const side of [0, 1] as const) {
      expect(stored[side + 1]).toMatchObject({
        id: start.sides[side].messageId,
        modelId: start.sides[side].modelId,
        compareId: start.compareId,
        picked: null,
        status: 'complete',
      });
    }
    const { title } = await prisma.conversation.findUniqueOrThrow({
      where: { id: conv },
    });
    expect(title).toBe('Hỏi gì đó');
  });

  it('has stored both answers before it says done', async () => {
    const order: string[] = [];
    const save = svc.savePair.bind(svc);
    vi.spyOn(svc, 'savePair').mockImplementation(async (...args) => {
      await new Promise((r) => setTimeout(r, 100));
      await save(...args);
      order.push('stored');
    });
    const write: unknown = Reflect.get(http.ServerResponse.prototype, 'write');
    vi.spyOn(http.ServerResponse.prototype, 'write').mockImplementation(
      function (this: http.ServerResponse, ...args: unknown[]) {
        if (String(args[0]).includes('"done"')) order.push('done');
        return (write as (...a: unknown[]) => boolean).apply(this, args);
      },
    );
    await compare().expect(200);
    expect(order).toEqual(['stored', 'done']);
  });

  it('does not say done when the answers could not be stored', async () => {
    vi.spyOn(svc, 'savePair').mockRejectedValue(new Error('db down'));
    const res = await compare().expect(200);
    expect(events(res.text).some((e) => e.type === 'done')).toBe(false);
    vi.restoreAllMocks();
    // Nothing is locked, and the question can be asked again.
    const [question] = await rows();
    await compare({
      isNew: false,
      message: userMessage('Câu hỏi', question!.id),
    }).expect(200);
    expect(await rows()).toHaveLength(3);
  });

  it('gives both models the same history and system prompt', async () => {
    await chat({ isNew: true, message: userMessage('câu một') }).expect(200);
    await request(app.getHttpServer())
      .put('/api/settings/instructions')
      .set('Cookie', cookieA)
      .send({ instructions: 'RULE-OF-ACCOUNT' })
      .expect(200);
    const skill = await request(app.getHttpServer())
      .post('/api/skills')
      .set('Cookie', cookieA)
      .send({ name: 'dich', description: 'd', instructions: 'SKILL-TEXT' })
      .expect(201);
    const a = textModel(['a']);
    const b = textModel(['b']);
    useModels(a, b);
    await compare({
      isNew: false,
      message: userMessage('câu hai'),
      skillId: skill.body.skill.id,
    }).expect(200);

    const prompt = JSON.stringify(a.doStreamCalls[0]!.prompt);
    expect(prompt).toBe(JSON.stringify(b.doStreamCalls[0]!.prompt));
    for (const part of [
      'câu một',
      'câu hai',
      'RULE-OF-ACCOUNT',
      'SKILL-TEXT',
    ]) {
      expect(prompt).toContain(part);
    }
    expect((await rows()).at(-3)).toMatchObject({ skillName: 'dich' });
  });

  it.each([
    ['the same model twice', [A, A], 'REQUIRED'],
    ['one model', [A], 'REQUIRED'],
    ['three models', [A, B, 'c'], 'REQUIRED'],
    ['something else', 'x', 'REQUIRED'],
    ['an unknown model', [A, 'no-such-model'], 'MODEL_UNAVAILABLE'],
  ])('400 for %s, and nothing is stored', async (_what, modelIds, code) => {
    const res = await compare({ modelIds });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { modelIds: code },
    });
    expect(await prisma.conversation.count()).toBe(0);
  });

  it('400 for an empty message and an unknown skill, and nothing is stored', async () => {
    const empty = await compare({ message: userMessage('  ') });
    expect(empty.body).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { message: 'MESSAGE_EMPTY' },
    });
    const skill = await compare({ skillId: randomUUID() });
    expect(skill.body).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { skillId: 'SKILL_NOT_FOUND' },
    });
    expect(await prisma.conversation.count()).toBe(0);
  });

  it("404 in another user's conversation, new or not, and for an unknown one", async () => {
    await chat({ isNew: true }).expect(200);
    for (const isNew of [true, false]) {
      const res = await compare({ isNew }, cookieB);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
    }
    expect(await rows()).toHaveLength(2);
    conv = randomUUID();
    expect((await compare({ isNew: false })).status).toBe(404);
  });

  it('one side fails: the other one finishes and both are stored', async () => {
    useModels(rateModel(), textModel(['vẫn', ' ổn'], 30));
    const res = await compare().expect(200);
    const list = events(res.text);
    expect(list).toContainEqual({
      type: 'end',
      side: 0,
      status: 'error',
      errorCode: 'PROVIDER_RATE_LIMITED',
    });
    expect(textOfSide(list, 1)).toBe('vẫn ổn');
    expect(res.text).not.toContain('secret-project-123');
    const stored = await rows();
    expect(stored[1]).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_RATE_LIMITED',
      picked: null,
    });
    expect(stored[2]).toMatchObject({ status: 'complete', picked: null });
  });

  it('both sides fail: only the question is stored, and a retry answers it', async () => {
    useModels(rateModel(), rateModel());
    const message = userMessage();
    const res = await compare({ message }).expect(200);
    const list = events(res.text);
    expect(list.filter((e) => e.type === 'end')).toHaveLength(2);
    expect(list.at(-1)).toEqual({ type: 'done' });
    expect((await rows()).map((r) => r.role)).toEqual(['user']);

    useModels(textModel(['a']), textModel(['b']));
    await compare({ isNew: false, message }).expect(200);
    expect((await rows()).map(textOfRow)).toEqual(['Câu hỏi', 'a', 'b']);
  });

  it('the first-text limit ends one side while the other one streams on', async () => {
    app
      .get(ChatService)
      .setTimeoutsForTests({ firstTextMs: 200, totalMs: 5000 });
    useModels(silentModel(), slowModel());
    const list = events((await compare().expect(200)).text);
    const timedOut = list.findIndex((e) => e.type === 'end' && e.side === 0);
    expect(list[timedOut]).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
    expect(list.slice(timedOut).some((e) => e.type === 'delta')).toBe(true);
    expect(textOfSide(list, 1)).toBe(SLOW_PARTS.join(''));
  });

  describe('when the client hangs up', () => {
    it('stops both and keeps what each had', async () => {
      useModels(slowModel(), slowModel());
      await hangUp((seen) => seen.split('c3 ').length > 2);
      const full = SLOW_PARTS.join('');
      for (const row of await answersStored()) {
        expect(row).toMatchObject({ status: 'stopped', picked: null });
        const text = textOfRow(row);
        expect(text.length).toBeGreaterThan(0);
        expect(text.length).toBeLessThan(full.length);
        expect(full.startsWith(text)).toBe(true);
      }
    });

    it('keeps a finished side as finished', async () => {
      useModels(textModel(['xong']), slowModel());
      await hangUp((seen) => seen.includes('"end"') && seen.includes('c3 '));
      const [done, cut] = await answersStored();
      expect(done).toMatchObject({ status: 'complete' });
      expect(textOfRow(done!)).toBe('xong');
      expect(cut).toMatchObject({ status: 'stopped' });
    });

    it('stores no answer when there was no text yet', async () => {
      useModels(silentModel(), silentModel());
      await hangUp((seen) => seen.includes('"start"'));
      await new Promise((r) => setTimeout(r, 200));
      expect((await rows()).map((r) => r.role)).toEqual(['user']);
      useModels(textModel(['a']), textModel(['b']));
      const [question] = await rows();
      await compare({
        isNew: false,
        message: userMessage('Câu hỏi', question!.id),
      }).expect(200);
    });
  });

  it('409 CHAT_BUSY while it runs, free afterwards', async () => {
    useModels(slowModel(), slowModel());
    const first = compare().then((r) => r);
    await new Promise((r) => setTimeout(r, 250));
    for (const second of [
      await chat(),
      await chat({ trigger: 'regenerate-message', message: undefined }),
      await compare({ isNew: false }),
    ]) {
      expect(second.status).toBe(409);
      expect(second.body).toEqual({ code: 'CHAT_BUSY' });
    }
    expect((await first).status).toBe(200);
    expect((await compare({ isNew: false })).body).toEqual({
      code: 'COMPARE_PENDING',
    });
  });

  describe('while a pair waits', () => {
    const question = userMessage('hỏi', 'q1');
    beforeEach(async () => {
      await compare({ message: question }).expect(200);
    });

    it.each([
      ['a message', () => chat()],
      [
        'regenerate',
        () => chat({ trigger: 'regenerate-message', message: undefined }),
      ],
      ['another comparison', () => compare({ isNew: false })],
      // The connection was lost right before "done": it must not be asked twice.
      [
        'the same question again',
        () => compare({ isNew: false, message: question }),
      ],
    ])('409 COMPARE_PENDING for %s', async (_what, call) => {
      const res = await call();
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ code: 'COMPARE_PENDING' });
      expect(await rows()).toHaveLength(3);
    });

    it('an edit goes through', async () => {
      const [, l, r] = await rows();
      await chat({
        replaceFrom: 'q1',
        removes: [l!.id, r!.id],
        message: userMessage('hỏi khác', 'q2'),
      }).expect(200);
      const stored = await rows();
      expect(stored.map((m) => m.role)).toEqual(['user', 'assistant']);
      expect(stored[1]!.compareId).toBeNull();
    });
  });

  it('logs the failure of a side but no text', async () => {
    const logged: string[] = [];
    const keep = (...args: unknown[]) => void logged.push(args.join(' '));
    // The testing module drops everything below "error".
    Logger.overrideLogger({ log: keep, warn: keep, error: keep });
    useModels(rateModel(), textModel(['ANSWER-TEXT']));
    await compare({ message: userMessage('QUESTION-TEXT') }).expect(200);
    Logger.overrideLogger(['error']);
    const all = logged.join('');
    expect(all).toContain('PROVIDER_RATE_LIMITED');
    expect(all).not.toContain('QUESTION-TEXT');
    expect(all).not.toContain('ANSWER-TEXT');
    expect(all).not.toContain('secret-project-123');
  });
});
