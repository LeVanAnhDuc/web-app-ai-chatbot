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
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ProjectsService } from '../../src/modules/projects/projects.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { ownPrompt } from '../utils/prompt.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';

/** Answers "ok"; `delayMs` between chunks leaves time for something else to happen. */
function okModel(delayMs: number | null = null) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          { type: 'text-delta' as const, id: 't1', delta: 'o' },
          { type: 'text-delta' as const, id: 't1', delta: 'k' },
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

describe.skipIf(!hasDb)('POST /api/chat inside a project', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let conv: string;
  let model: MockLanguageModelV4;

  const server = () => app.getHttpServer();
  const useModel = (m: MockLanguageModelV4) => {
    model = m;
    app.get(ModelCatalog).overrideForTests({ [MODEL]: m });
  };
  const userMessage = (text: string, id: string = randomUUID()) => ({
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text }],
  });
  const send = (over: Record<string, unknown> = {}, cookie = cookieA) =>
    request(server())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send({
        conversationId: conv,
        isNew: true,
        modelId: MODEL,
        trigger: 'submit-message',
        message: userMessage('Xin chào'),
        ...over,
      });
  const again = (over: Record<string, unknown> = {}) =>
    send({ isNew: false, ...over });
  const regenerate = () =>
    again({ trigger: 'regenerate-message', message: undefined });

  const api = (method: 'post' | 'patch' | 'delete', path: string) =>
    request(server())[method](`/api${path}`).set('Cookie', cookieA);
  const change = (id: string, body: object) =>
    api('patch', `/projects/${id}`).send(body).expect(200);
  const addDoc = async (id: string, name: string, content: string) =>
    (
      await api('post', `/projects/${id}/documents`)
        .send({ name, content })
        .expect(201)
    ).body.document.id as string;
  /** A project with instructions `<tag>-RULE` and a document "note.md" saying `<tag>-DOC`. */
  const makeProject = async (tag: string) => {
    const res = await api('post', '/projects').send({ name: tag }).expect(201);
    const id = res.body.project.id as string;
    await change(id, { instructions: `${tag}-RULE` });
    await addDoc(id, 'note.md', `${tag}-DOC`);
    return id;
  };
  const instructAccount = (instructions: string) =>
    request(server())
      .put('/api/settings/instructions')
      .set('Cookie', cookieA)
      .send({ instructions })
      .expect(200);

  const systemOf = (call: MockLanguageModelV4['doStreamCalls'][number]) =>
    ownPrompt(call.prompt).find((m) => m.role === 'system')?.content as
      string | undefined;
  /** The system prompt of the last model call. */
  const system = () => systemOf(model.doStreamCalls.at(-1)!);
  const projectOf = async (id = conv) =>
    (await prisma.conversation.findUniqueOrThrow({ where: { id } })).projectId;

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'cp-a@example.com');
    cookieB = await registerUser(app, 'cp-b@example.com');
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.project.deleteMany();
    await prisma.skill.deleteMany();
    await prisma.user.updateMany({ data: { instructions: '' } });
    conv = randomUUID();
    useModel(okModel());
  });
  afterAll(async () => {
    await app.close();
  });

  it('binds a new conversation to the project, for good', async () => {
    const x = await makeProject('X');
    const y = await makeProject('Y');
    await send({ projectId: x }).expect(200);
    expect(await projectOf()).toBe(x);
    // Later values are not looked at, whatever they are.
    for (const projectId of [y, undefined, 'nope', randomUUID()]) {
      await again({ projectId }).expect(200);
      expect(system()).toContain('X-RULE');
      expect(system()).not.toContain('Y-RULE');
    }
    await send({ projectId: y }).expect(200); // isNew again, as in a retry
    expect(await projectOf()).toBe(x);
  });

  it('does not move a conversation from outside into a project', async () => {
    const x = await makeProject('X');
    await send().expect(200);
    await again({ projectId: x }).expect(200);
    expect(await projectOf()).toBeNull();
    expect(system()).toBeUndefined();
  });

  it.each(['foreign', 'unknown', 'malformed'])(
    '404 for a new conversation in a %s project, and nothing is stored',
    async (kind) => {
      const x = await makeProject('X');
      const projectId = { foreign: x, unknown: randomUUID(), malformed: 'x' }[
        kind
      ];
      const res = await send(
        { projectId },
        kind === 'foreign' ? cookieB : cookieA,
      );
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
      expect(await prisma.conversation.count()).toBe(0);
      expect(model.doStreamCalls).toHaveLength(0);
    },
  );

  it('404 when the project goes away between the check and the write', async () => {
    const gone = vi
      .spyOn(app.get(ProjectsService), 'findOwned')
      .mockResolvedValueOnce({ id: randomUUID(), name: 'gone' });
    const res = await send({ projectId: randomUUID() });
    gone.mockRestore();
    expect(res.status).toBe(404);
    expect(await prisma.conversation.count()).toBe(0);
  });

  it('sends account, project, documents and skill in that order', async () => {
    const x = await makeProject('X');
    await addDoc(x, 'second.md', 'SECOND-DOC');
    await instructAccount('ACCOUNT-RULE');
    const skill = await api('post', '/skills')
      .send({ name: 'dich', description: 'd', instructions: 'SKILL-RULE' })
      .expect(201);
    await send({ projectId: x, skillId: skill.body.skill.id }).expect(200);
    const prompt = system()!;
    const at = [
      'ACCOUNT-RULE',
      'X-RULE',
      'X-DOC',
      'SECOND-DOC',
      'SKILL-RULE',
    ].map((part) => prompt.indexOf(part));
    expect(at[0]).toBeGreaterThan(-1);
    expect(at).toEqual(at.toSorted((a, b) => a - b));
    expect(prompt).toContain('note.md');
  });

  it('leaves the account instructions out once the project turned them off', async () => {
    const x = await makeProject('X');
    await instructAccount('ACCOUNT-RULE');
    await send({ projectId: x }).expect(200);
    expect(system()).toContain('ACCOUNT-RULE');

    await change(x, { useAccountInstructions: false });
    await again().expect(200);
    expect(system()).not.toContain('ACCOUNT-RULE');
    expect(system()).toContain('X-RULE');

    // Also when the project has nothing of its own to say.
    await change(x, { instructions: '' });
    await prisma.projectDocument.deleteMany();
    await again().expect(200);
    expect(system()).toBeUndefined();

    // Conversations outside are not affected.
    conv = randomUUID();
    await send().expect(200);
    expect(system()).toContain('ACCOUNT-RULE');
  });

  it('never mixes two projects and the outside answered at the same time', async () => {
    const x = await makeProject('X');
    const y = await makeProject('Y');
    const places: [string, string | undefined][] = [
      ['ask-x', x],
      ['ask-y', y],
      ['ask-none', undefined],
    ];
    await Promise.all(
      places.map(([text, projectId]) =>
        send({
          conversationId: randomUUID(),
          projectId,
          message: userMessage(text),
        }).expect(200),
      ),
    );
    const promptFor = (text: string) =>
      systemOf(
        model.doStreamCalls.find((c) =>
          JSON.stringify(c.prompt).includes(text),
        )!,
      );
    const [forX, forY] = [promptFor('ask-x'), promptFor('ask-y')];
    expect(forX).toMatch(/X-RULE[^]*X-DOC/);
    expect(forX).not.toMatch(/Y-/);
    expect(forY).toMatch(/Y-RULE[^]*Y-DOC/);
    expect(forY).not.toMatch(/X-/);
    expect(promptFor('ask-none')).toBeUndefined();
  });

  it('applies changed instructions and documents to the very next turn', async () => {
    const x = await makeProject('X');
    await send({ projectId: x }).expect(200);
    await change(x, { instructions: 'NEW-RULE' });
    await prisma.projectDocument.deleteMany();
    await addDoc(x, 'new.md', 'NEW-DOC');
    await again().expect(200);
    expect(system()).toMatch(/NEW-RULE[^]*NEW-DOC/);
    expect(system()).not.toMatch(/X-RULE|X-DOC/);
  });

  it('uses the project for a regenerate and an edit too', async () => {
    const x = await makeProject('X');
    await send({
      projectId: x,
      message: userMessage('một', 'u1'),
    }).expect(200);
    await regenerate().expect(200);
    expect(system()).toMatch(/X-RULE[^]*X-DOC/);
    const answer = await prisma.message.findFirstOrThrow({
      where: { conversationId: conv, role: 'assistant' },
    });
    await again({
      message: userMessage('hai', 'u2'),
      replaceFrom: 'u1',
      removes: [answer.id],
    }).expect(200);
    expect(model.doStreamCalls).toHaveLength(3);
    expect(system()).toMatch(/X-RULE[^]*X-DOC/);
  });

  it('moves the project to the top when a message is sent', async () => {
    const x = await makeProject('X');
    const old = new Date(Date.UTC(2026, 0, 1));
    const rewind = () =>
      prisma.project.updateMany({ data: { updatedAt: old } });
    const updatedAt = async () =>
      (await prisma.project.findUniqueOrThrow({ where: { id: x } })).updatedAt;
    await rewind();
    await send({ projectId: x }).expect(200);
    expect((await updatedAt()).getTime()).toBeGreaterThan(old.getTime());
    await rewind();
    await again().expect(200);
    expect((await updatedAt()).getTime()).toBeGreaterThan(old.getTime());
    await rewind();
    conv = randomUUID();
    await send().expect(200);
    expect(await updatedAt()).toEqual(old);
  });

  it('ends cleanly and leaves nothing behind when the project is deleted meanwhile', async () => {
    const x = await makeProject('X');
    useModel(okModel(150));
    const message = userMessage('Xin chào');
    const answer = send({ projectId: x, message }).then((res) => res);
    await vi.waitFor(() => expect(model.doStreamCalls).toHaveLength(1), 5000);
    await api('delete', `/projects/${x}`).expect(204);

    const res = await answer;
    expect(res.status).toBe(200);
    expect(res.text).toContain('[DONE]');
    expect(res.text).not.toContain('"type":"error"');
    expect(await prisma.conversation.count()).toBe(0);
    expect(await prisma.message.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);

    // The next turn, or a retry of the first one, does not bring it back.
    await again().expect(404);
    await send({ projectId: x, message }).expect(404);
    expect(await prisma.conversation.count()).toBe(0);
  });
});
