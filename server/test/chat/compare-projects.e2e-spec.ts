import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { SearchHit } from '@ai-chatbot/shared';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { ownPrompt } from '../utils/prompt.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const A = 'gemini-flash-lite';
const B = 'nemotron-lightning';

/** Streams `words`, `delayMs` apart. */
function wordsModel(words: string[], delayMs: number | null = null) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          ...words.map((delta) => ({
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

describe.skipIf(!hasDb)('POST /api/chat/compare inside a project', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let conv: string;
  let project: string;
  let models: [MockLanguageModelV4, MockLanguageModelV4];

  const useModels = (a: MockLanguageModelV4, b: MockLanguageModelV4) => {
    models = [a, b];
    app.get(ModelCatalog).overrideForTests({ [A]: a, [B]: b });
  };
  const api = (method: 'get' | 'post' | 'put' | 'patch', path: string) =>
    request(app.getHttpServer())[method](`/api${path}`).set('Cookie', cookieA);
  const compare = (over: Record<string, unknown> = {}, cookie = cookieA) =>
    request(app.getHttpServer())
      .post('/api/chat/compare')
      .set('Cookie', cookie)
      .send({
        conversationId: conv,
        isNew: true,
        projectId: project,
        modelIds: [A, B],
        message: {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Câu hỏi dàn ý' }],
        },
        ...over,
      });
  /** The system prompt each of the two models was last given. */
  const systems = () =>
    models.map(
      (m) =>
        ownPrompt(m.doStreamCalls.at(-1)!.prompt).find(
          (p) => p.role === 'system',
        )?.content as string | undefined,
    );
  const listed = async (query = '') =>
    ((await api('get', `/conversations${query}`).expect(200)).body.items ??
      []) as { id: string }[];
  const search = async (q: string) =>
    (await api('get', `/search?q=${encodeURIComponent(q)}`).expect(200)).body
      .items as SearchHit[];

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'cmpp-a@example.com');
    cookieB = await registerUser(app, 'cmpp-b@example.com');
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.project.deleteMany();
    await api('put', '/settings/instructions')
      .send({ instructions: 'ACCOUNT-RULE' })
      .expect(200);
    const res = await api('post', '/projects').send({ name: 'Luận văn' });
    project = res.body.project.id as string;
    await api('patch', `/projects/${project}`)
      .send({ instructions: 'X-RULE' })
      .expect(200);
    await api('post', `/projects/${project}/documents`)
      .send({ name: 'note.md', content: 'X-DOC' })
      .expect(201);
    conv = randomUUID();
    useModels(wordsModel(['trai', 'words']), wordsModel(['phai', 'words']));
  });
  afterAll(async () => {
    await app.close();
  });

  it('starts the conversation in the project and tells both models about it', async () => {
    const before = await prisma.project.findUniqueOrThrow({
      where: { id: project },
    });
    await compare().expect(200);
    const row = await prisma.conversation.findUniqueOrThrow({
      where: { id: conv },
      include: { project: true },
    });
    expect(row.projectId).toBe(project);
    expect(row.project!.updatedAt.getTime()).toBeGreaterThan(
      before.updatedAt.getTime(),
    );
    const [left, right] = systems();
    expect(left).toBe(right);
    for (const part of ['ACCOUNT-RULE', 'X-RULE', 'X-DOC']) {
      expect(left).toContain(part);
    }
  });

  it('leaves the account instructions out of both once the project turned them off', async () => {
    await api('patch', `/projects/${project}`)
      .send({ useAccountInstructions: false })
      .expect(200);
    await compare().expect(200);
    for (const system of systems()) {
      expect(system).not.toContain('ACCOUNT-RULE');
      expect(system).toContain('X-RULE');
    }
  });

  it("404 in someone else's project, and nothing is stored", async () => {
    const res = await compare({}, cookieB);
    expect(res.status).toBe(404);
    expect(await prisma.conversation.count()).toBe(0);
    expect(models[0].doStreamCalls).toHaveLength(0);
  });

  it('a pair that waits is one conversation, listed and found under its project', async () => {
    await compare().expect(200);
    expect(await listed(`?projectId=${project}`)).toEqual([
      expect.objectContaining({ id: conv }),
    ]);
    expect(await listed()).toEqual([]);
    const { body } = await api('get', `/projects/${project}`).expect(200);
    expect(body.project.conversationCount).toBe(1);

    const ref = { id: project, name: 'Luận văn' };
    expect(await search('dàn ý')).toEqual([
      expect.objectContaining({ kind: 'title', id: conv, project: ref }),
    ]);
    expect(await search('traiwords')).toEqual([]);

    const pair = await prisma.message.findMany({
      where: { conversationId: conv, role: 'assistant' },
      orderBy: { seq: 'asc' },
    });
    await api(
      'post',
      `/conversations/${conv}/compare/${pair[0]!.compareId}/pick`,
    )
      .send({ messageId: pair[0]!.id })
      .expect(200);
    expect(await search('traiwords')).toEqual([
      expect.objectContaining({ kind: 'message', id: conv, project: ref }),
    ]);
    expect(await search('phaiwords')).toEqual([]);
  });

  it('a project deleted meanwhile stays deleted, and nothing stays locked', async () => {
    const slow = Array.from({ length: 30 }, (_, i) => `c${i} `);
    useModels(wordsModel(slow, 10), wordsModel(slow, 10));
    const running = compare().then((res) => res);
    await vi.waitFor(() =>
      expect(models.every((m) => m.doStreamCalls.length === 1)).toBe(true),
    );
    await request(app.getHttpServer())
      .delete(`/api/projects/${project}`)
      .set('Cookie', cookieA)
      .expect(204);
    const res = await running;
    // Nothing was kept, so the client is not told that there is something to pick.
    expect(res.text).not.toContain('"type":"done"');
    expect(await prisma.conversation.count()).toBe(0);
    expect(await prisma.message.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    // The same id again, outside: 409 CHAT_BUSY if the lock had been left behind.
    await compare({ projectId: undefined }).expect(200);
  });
});
