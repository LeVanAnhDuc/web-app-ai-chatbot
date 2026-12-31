import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { ModelList, ModelSwitch } from '@ai-chatbot/shared';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { MODELS } from '../../src/modules/ai/models.config.js';
import { FailedModels } from '../../src/modules/chat/failed-models.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { error, finishWith, modelOf, say } from '../utils/answer-run.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const A = 'gemini-flash-lite';
const G31 = 'gemini-3-1-flash-lite';
/** The first stand-in for A among those with a key, and the next one. */
const B = 'nemotron-super-vl';
const C = 'nemotron-lightning';
const KEYLESS = 'groq-qwen-3-8-27b';
const WITH_KEY = [A, G31, C, B];

const refused = (field: string) => ({
  code: 'VALIDATION_FAILED',
  fields: { [field]: 'MODEL_UNAVAILABLE' },
});

describe.skipIf(!hasDb)('models switched off by an admin (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: string;
  let member: string;

  const http = () => request(app.getHttpServer());
  const get = (path: string, cookie = member) =>
    http().get(`/api${path}`).set('Cookie', cookie);
  const put = (id: string, body: object, cookie = admin) =>
    http().put(`/api/admin/models/${id}`).set('Cookie', cookie).send(body);
  const switchOff = (id: string) => put(id, { enabled: false }).expect(204);
  const off = async () =>
    (await prisma.disabledModel.findMany()).map((m) => m.modelId).sort();
  const offered = async () =>
    ((await get('/models').expect(200)).body as ModelList).models.map(
      (m) => m.id,
    );
  const question = () => ({
    id: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text: 'Xin chào' }],
  });
  const chat = (over: object = {}) =>
    http()
      .post('/api/chat')
      .set('Cookie', member)
      .send({
        conversationId: randomUUID(),
        isNew: true,
        modelId: A,
        trigger: 'submit-message',
        message: question(),
        ...over,
      });
  const answers = () => modelOf([...say('Chào bạn'), finishWith(10, 5)]);
  const useModels = (named: Record<string, MockLanguageModelV4>) =>
    app.get(ModelCatalog).overrideForTests({
      ...Object.fromEntries(WITH_KEY.map((id) => [id, answers()])),
      ...named,
    });

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    admin = await registerUser(app, 'admin@example.com');
    await prisma.user.updateMany({ data: { role: 'admin' } });
    member = await registerUser(app, 'member@example.com');
  });
  beforeEach(async () => {
    await prisma.disabledModel.deleteMany();
    await prisma.conversation.deleteMany();
    await prisma.usageDaily.deleteMany();
    app.get(FailedModels).forgetForTests();
    useModels({});
  });
  afterAll(() => app?.close());

  describe('the switches', () => {
    it('are a 404 for other accounts, and 401 without a session', async () => {
      await get('/admin/models').expect(404);
      await put(A, { enabled: false }, member).expect(404);
      await http().get('/api/admin/models').expect(401);
      expect(await off()).toEqual([]);
    });

    it('list every model of the config, all on at first', async () => {
      const res = await get('/admin/models', admin).expect(200);
      expect(res.body).toEqual({
        models: MODELS.map(({ id, label, provider }) => ({
          modelId: id,
          label,
          provider,
          enabled: true,
          hasKey: WITH_KEY.includes(id),
        })),
      });
    });

    it('take a model from everybody and give it back', async () => {
      await switchOff(A);
      await switchOff(A); // Twice is the same as once.
      expect(await offered()).toEqual([G31, C, B]);
      const { off: named } = (await get('/models')).body as ModelList;
      expect(named.find((m) => m.id === A)?.label).toBe(
        'Gemini 3.5 Flash-Lite',
      );
      const { models } = (await get('/admin/models', admin)).body as {
        models: ModelSwitch[];
      };
      expect(models.filter((m) => !m.enabled).map((m) => m.modelId)).toEqual([
        A,
      ]);
      await put(A, { enabled: true }).expect(204);
      expect(await offered()).toEqual(WITH_KEY);
    });

    it('refuse a model that is unknown or has no key, and a bad body', async () => {
      for (const id of ['nope', KEYLESS]) {
        const res = await put(id, { enabled: false }).expect(400);
        expect(res.body).toEqual(refused('modelId'));
      }
      for (const body of [{}, { enabled: 'false' }, { enabled: null }]) {
        await put(A, body).expect(400);
      }
      expect(await off()).toEqual([]);
    });

    it('keep the last model that can be used', async () => {
      for (const id of [G31, B, C]) await switchOff(id);
      const res = await put(A, { enabled: false }).expect(409);
      expect(res.body).toEqual({ code: 'LAST_MODEL' });
      expect(await offered()).toEqual([A]);
    });

    it('keep one when the last two are switched off at once', async () => {
      for (const id of [G31, B]) await switchOff(id);
      const both = await Promise.all(
        [A, C].map((id) => put(id, { enabled: false })),
      );
      expect(both.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([
        204, 409,
      ]);
      expect(await offered()).toHaveLength(1);
    });

    it('can be switched on when none is left', async () => {
      await prisma.disabledModel.createMany({
        data: WITH_KEY.map((modelId) => ({ modelId })),
      });
      expect(await offered()).toEqual([]);
      await put(A, { enabled: true }).expect(204);
      expect(await offered()).toEqual([A]);
    });
  });

  describe('a model that is off', () => {
    it('is refused in a chat and a comparison, before anything is stored', async () => {
      await switchOff(A);
      const one = await chat().expect(400);
      expect(one.body).toEqual(refused('modelId'));
      const two = await http()
        .post('/api/chat/compare')
        .set('Cookie', member)
        .send({
          conversationId: randomUUID(),
          isNew: true,
          modelIds: [C, A],
          trigger: 'submit-message',
          message: question(),
        })
        .expect(400);
      expect(two.body).toEqual(refused('modelIds'));
      expect(await prisma.conversation.count()).toBe(0);
      await chat({ modelId: C }).expect(200);
    });

    it('does not stand in for one that fails', async () => {
      await switchOff(B);
      const second = answers();
      useModels({ [A]: modelOf([error(429)]), [B]: second });
      await chat({ fallback: true }).expect(200);
      expect(second.doStreamCalls).toHaveLength(0);
      const answer = await prisma.message.findFirstOrThrow({
        where: { role: 'assistant' },
      });
      expect(answer.modelId).toBe(C);
    });

    it('cannot become the default of a project', async () => {
      const created = await http()
        .post('/api/projects')
        .set('Cookie', member)
        .send({ name: 'Luận văn' })
        .expect(201);
      const id = (created.body.project ?? created.body).id as string;
      await switchOff(A);
      const save = (defaultModelId: string) =>
        http()
          .patch(`/api/projects/${id}`)
          .set('Cookie', member)
          .send({ defaultModelId });
      const res = await save(A).expect(400);
      expect(res.body).toEqual(refused('defaultModelId'));
      await save(C).expect(200);
    });

    it('is in the usage of today only when it was used', async () => {
      await chat().expect(200);
      await switchOff(A);
      await switchOff(G31);
      const res = await get('/usage/today').expect(200);
      const ids = (res.body.models as { modelId: string }[]).map(
        (m) => m.modelId,
      );
      expect(ids.sort()).toEqual([A, B, C].sort());
    });
  });
});
