import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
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
import type {
  ProjectDetail,
  ProjectDocumentInfo,
  ProjectPage,
} from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
const byNumber = (a: number, b: number) => a - b;

describe.skipIf(!hasDb)('/api/projects (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  const T0 = Date.UTC(2026, 0, 1);

  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    cookie: string,
    body?: unknown,
  ) => {
    const req = request(app.getHttpServer())
      [method](`/api/projects${path}`)
      .set('Cookie', cookie);
    return body === undefined ? req : req.send(body as object);
  };
  const create = (body: unknown = { name: 'Luận văn' }, cookie = cookieA) =>
    call('post', '', cookie, body);
  const made = async (body?: unknown, cookie = cookieA) =>
    (await create(body, cookie).expect(201)).body.project as ProjectDetail;
  const read = async (id: string, cookie = cookieA) =>
    (await call('get', `/${id}`, cookie).expect(200)).body
      .project as ProjectDetail;
  const patch = (id: string, body: unknown, cookie = cookieA) =>
    call('patch', `/${id}`, cookie, body);
  const addDoc = (id: string, content: string, name = 'a.md') =>
    call('post', `/${id}/documents`, cookieA, { name, content });
  const list = async (query = '', cookie = cookieA) =>
    (await call('get', query, cookie).expect(200)).body as ProjectPage;

  const seed = (count: number) =>
    prisma.project.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        userId: userA,
        name: `p${i}`,
        updatedAt: new Date(T0 + i * 1000),
      })),
    });
  const seedConversation = (projectId: string | null) =>
    prisma.conversation.create({
      data: {
        id: randomUUID(),
        userId: userA,
        projectId,
        title: 't',
        lastMessageAt: new Date(T0),
      },
    });

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'project-a@example.com');
    cookieB = await registerUser(app, 'project-b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'project-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.project.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it('401 without the cookie on every route', async () => {
    const id = randomUUID();
    const bare = request(app.getHttpServer());
    await bare.get('/api/projects').expect(401);
    await bare.post('/api/projects').send({ name: 'x' }).expect(401);
    await bare.get(`/api/projects/${id}`).expect(401);
    await bare.patch(`/api/projects/${id}`).send({ name: 'x' }).expect(401);
    await bare.delete(`/api/projects/${id}`).expect(401);
    await bare.post(`/api/projects/${id}/documents`).send({}).expect(401);
    await bare.delete(`/api/projects/${id}/documents/${id}`).expect(401);
  });

  describe('create', () => {
    it('needs only a name', async () => {
      const project = await made({ name: ' Luận văn \u0000' });
      expect(project).toEqual({
        id: expect.any(String),
        name: 'Luận văn',
        description: '',
        updatedAt: expect.any(String),
        conversationCount: 0,
        documentCount: 0,
        instructions: '',
        useAccountInstructions: true,
        defaultModelId: null,
        documents: [],
        documentChars: 0,
      });
      expect(await read(project.id)).toEqual(project);
    });

    it('accepts the exact limits, counted in code points', async () => {
      const body = { name: '😀'.repeat(100), description: '😀'.repeat(200) };
      expect(await made(body)).toMatchObject(body);
    });

    it.each([
      [{}, { name: 'REQUIRED' }],
      [{ name: ' \n\u0000' }, { name: 'REQUIRED' }],
      [{ name: 'x'.repeat(101) }, { name: 'TEXT_TOO_LONG' }],
      [
        { name: 'x', description: 'x'.repeat(201) },
        { description: 'TEXT_TOO_LONG' },
      ],
      [{ name: 'x', description: null }, { description: 'REQUIRED' }],
    ])('400 for %j', async (body, fields) => {
      const res = await create(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ code: 'VALIDATION_FAILED', fields });
    });

    it('409 LIMIT_REACHED for the 51st project', async () => {
      await seed(50);
      const res = await create();
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ code: 'LIMIT_REACHED' });
      await made(undefined, cookieB);
    });

    it('lets exactly one of two parallel creates through at 49', async () => {
      await seed(49);
      const results = await Promise.all([
        create().then((r) => r.status),
        create().then((r) => r.status),
      ]);
      expect(results.toSorted(byNumber)).toEqual([201, 409]);
      expect(await prisma.project.count()).toBe(50);
    });
  });

  describe('list', () => {
    it('pages 25 projects as 20 + 5, newest update first', async () => {
      await seed(25);
      const p1 = await list();
      const p2 = await list(`?cursor=${p1.nextCursor}`);
      expect([p1.items.length, p2.items.length]).toEqual([20, 5]);
      expect(p2.nextCursor).toBeNull();
      expect([...p1.items, ...p2.items].map((p) => p.name)).toEqual(
        Array.from({ length: 25 }, (_, i) => `p${24 - i}`),
      );
      expect(p1.items[0]!.updatedAt).toBe(new Date(T0 + 24_000).toISOString());
    });

    it('counts conversations and documents, and shows neither instructions nor documents', async () => {
      const busy = await made({ name: 'busy' });
      await made({ name: 'empty' });
      await patch(busy.id, { instructions: 'SECRET' }).expect(200);
      await addDoc(busy.id, 'SECRET').expect(201);
      await seedConversation(busy.id);
      await seedConversation(busy.id);
      await seedConversation(null);
      const page = await list();
      expect(
        page.items.map((p) => [p.name, p.conversationCount, p.documentCount]),
      ).toEqual([
        ['busy', 2, 1],
        ['empty', 0, 0],
      ]);
      expect(JSON.stringify(page)).not.toContain('SECRET');
    });

    it('sends the same number of queries for 1 project as for 20', async () => {
      const spy = vi.spyOn(pg.Client.prototype, 'query');
      const queries = async () => {
        spy.mockClear();
        await list();
        return spy.mock.calls.length;
      };
      await seed(1);
      const one = await queries();
      await seed(19);
      const twenty = await queries();
      spy.mockRestore();
      expect(one).toBeGreaterThan(0);
      expect(twenty).toBe(one);
    });

    it.each(['?cursor=nope', '?limit=0', '?limit=101'])(
      '400 for %s',
      async (query) => {
        await call('get', query, cookieA).expect(400);
      },
    );
  });

  describe('update', () => {
    it.each([
      { name: 'Tên mới' },
      { description: 'Mô tả' },
      { instructions: 'Văn phong học thuật.\nCó dẫn nguồn.' },
      { useAccountInstructions: false },
      { defaultModelId: MODEL },
    ])('changes only %j', async (change) => {
      const before = await made({ name: 'Cũ', description: 'cũ' });
      const { project } = (await patch(before.id, change).expect(200)).body as {
        project: ProjectDetail;
      };
      expect(project).toEqual({
        ...before,
        ...change,
        updatedAt: project.updatedAt,
      });
      expect(await read(before.id)).toEqual(project);
    });

    it('null clears the default model; empty text clears the others', async () => {
      const { id } = await made({ name: 'x', description: 'd' });
      await patch(id, { defaultModelId: MODEL, instructions: 'i' }).expect(200);
      await patch(id, {
        defaultModelId: null,
        instructions: '',
        description: '',
      }).expect(200);
      expect(await read(id)).toMatchObject({
        defaultModelId: null,
        instructions: '',
        description: '',
      });
    });

    it.each([
      [{ defaultModelId: 'nope' }, { defaultModelId: 'MODEL_UNAVAILABLE' }],
      // Known, but its provider key is not set.
      [
        { defaultModelId: 'nemotron-lightning' },
        { defaultModelId: 'MODEL_UNAVAILABLE' },
      ],
      [{ defaultModelId: 5 }, { defaultModelId: 'MODEL_UNAVAILABLE' }],
      [{ defaultModelId: '' }, { defaultModelId: 'MODEL_UNAVAILABLE' }],
      [{ name: '' }, { name: 'REQUIRED' }],
      [{ name: null }, { name: 'REQUIRED' }],
      [{ instructions: 'x'.repeat(2001) }, { instructions: 'TEXT_TOO_LONG' }],
      [
        { useAccountInstructions: 'no' },
        { useAccountInstructions: 'REQUIRED' },
      ],
      [
        { useAccountInstructions: null },
        { useAccountInstructions: 'REQUIRED' },
      ],
    ])('400 for %j', async (body, fields) => {
      const before = await made();
      const res = await patch(before.id, body);
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual(fields);
      expect(await read(before.id)).toEqual(before);
    });

    it('keeps the searchable copy of the name in step', async () => {
      const { id } = await made({ name: 'Đồ án' });
      const stored = () => prisma.project.findUniqueOrThrow({ where: { id } });
      expect((await stored()).nameSearch).toBe('do an');
      await patch(id, { name: 'Luận văn' }).expect(200);
      expect((await stored()).nameSearch).toBe('luan van');
      await patch(id, { description: 'd' }).expect(200);
      expect((await stored()).nameSearch).toBe('luan van');
    });
  });

  describe('documents', () => {
    it('lists them oldest first with their length, never their text', async () => {
      const { id } = await made();
      const added = (await addDoc(id, ' SECRET😀\u0000 ', ' a.md ').expect(201))
        .body.document as ProjectDocumentInfo;
      expect(added).toEqual({
        id: expect.any(String),
        name: 'a.md',
        charCount: 7,
        createdAt: expect.any(String),
      });
      await addDoc(id, 'hai', 'b.md').expect(201);
      const project = await read(id);
      expect(project.documents.map((d) => d.name)).toEqual(['a.md', 'b.md']);
      expect(project.documents[0]).toEqual(added);
      expect(project).toMatchObject({ documentCount: 2, documentChars: 10 });
      expect(JSON.stringify(project)).not.toContain('SECRET');
    });

    it('removes one', async () => {
      const { id } = await made();
      const doc = (await addDoc(id, 'một').expect(201)).body.document;
      await addDoc(id, 'hai', 'b.md').expect(201);
      await call('delete', `/${id}/documents/${doc.id}`, cookieA).expect(204);
      await call('delete', `/${id}/documents/${doc.id}`, cookieA).expect(404);
      expect((await read(id)).documents.map((d) => d.name)).toEqual(['b.md']);
    });

    it.each([
      [{ content: 'x' }, { name: 'REQUIRED' }],
      [{ name: 'a', content: ' \u0000\n' }, { content: 'REQUIRED' }],
      [{ name: 'x'.repeat(121), content: 'x' }, { name: 'TEXT_TOO_LONG' }],
      [
        { name: 'a', content: 'x'.repeat(20_001) },
        { content: 'DOCUMENTS_TOO_LONG' },
      ],
    ])('400 for a bad document (%#)', async (body, fields) => {
      const { id } = await made();
      const res = await call('post', `/${id}/documents`, cookieA, body);
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual(fields);
    });

    it('400 DOCUMENTS_TOO_LONG once all of them together pass 20 000', async () => {
      const { id } = await made();
      await addDoc(id, 'x'.repeat(12_000)).expect(201);
      const res = await addDoc(id, 'x'.repeat(8_001));
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { content: 'DOCUMENTS_TOO_LONG' },
      });
      // Counted in code points, after U+0000 and the outer spaces are gone.
      await addDoc(id, ` ${'😀'.repeat(8_000)}\u0000 `).expect(201);
      expect((await read(id)).documentChars).toBe(20_000);
    });

    it('stores exactly one of two parallel documents of 12 000', async () => {
      const { id } = await made();
      const results = await Promise.all([
        addDoc(id, 'x'.repeat(12_000)).then((r) => r.status),
        addDoc(id, 'y'.repeat(12_000)).then((r) => r.status),
      ]);
      expect(results.toSorted(byNumber)).toEqual([201, 400]);
      expect((await read(id)).documentChars).toBe(12_000);
    });

    it('409 LIMIT_REACHED for the 21st, also when two arrive together at 19', async () => {
      const { id } = await made();
      await prisma.projectDocument.createMany({
        data: Array.from({ length: 19 }, (_, i) => ({
          projectId: id,
          name: `d${i}`,
          content: 'x',
          charCount: 1,
        })),
      });
      const results = await Promise.all([
        addDoc(id, 'x').then((r) => r.status),
        addDoc(id, 'x').then((r) => r.status),
      ]);
      expect(results.toSorted(byNumber)).toEqual([201, 409]);
      const res = await addDoc(id, 'x');
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ code: 'LIMIT_REACHED' });
    });
  });

  it('deleting a project takes its documents and conversations and nothing else', async () => {
    const gone = await made({ name: 'gone' });
    const kept = await made({ name: 'kept' });
    for (const { id } of [gone, kept]) {
      await addDoc(id, 'x').expect(201);
      const conv = await seedConversation(id);
      await prisma.message.create({
        data: { id: 'm', conversationId: conv.id, role: 'user', parts: [] },
      });
    }
    await seedConversation(null);

    await call('delete', `/${gone.id}`, cookieA).expect(204);
    await call('get', `/${gone.id}`, cookieA).expect(404);
    await call('delete', `/${gone.id}`, cookieA).expect(404);
    expect(await prisma.projectDocument.count()).toBe(1);
    expect(await prisma.message.count()).toBe(1);
    const left = await prisma.conversation.findMany();
    expect(new Set(left.map((c) => c.projectId))).toEqual(
      new Set([kept.id, null]),
    );
  });

  it("404 for another user's project on every route, and nothing changes", async () => {
    const { id } = await made();
    const doc = (await addDoc(id, 'x').expect(201)).body.document;
    const before = await read(id);
    const tries = [
      call('get', `/${id}`, cookieB),
      call('patch', `/${id}`, cookieB, { name: 'hacked' }),
      call('delete', `/${id}`, cookieB),
      call('post', `/${id}/documents`, cookieB, { name: 'a', content: 'x' }),
      call('delete', `/${id}/documents/${doc.id}`, cookieB),
    ];
    for (const attempt of tries) {
      const res = await attempt;
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ code: 'NOT_FOUND' });
    }
    expect((await list('', cookieB)).items).toEqual([]);
    expect(await read(id)).toEqual(before);
  });

  it('404 for a document named under a different project of the same user', async () => {
    const owner = await made();
    const other = await made();
    const doc = (await addDoc(owner.id, 'x').expect(201)).body.document;
    const path = `/${other.id}/documents/${doc.id}`;
    await call('delete', path, cookieA).expect(404);
    expect((await read(owner.id)).documents).toHaveLength(1);
  });

  it('404 for a malformed id', async () => {
    const { id } = await made();
    await call('get', '/nope', cookieA).expect(404);
    await patch('nope', { name: 'x' }).expect(404);
    await call('delete', '/nope', cookieA).expect(404);
    await addDoc('nope', 'x').expect(404);
    await call('delete', `/${id}/documents/nope`, cookieA).expect(404);
  });
});
