import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import type { PluginPackage } from '../../src/modules/plugins/package-loader.js';
import { PackagesService } from '../../src/modules/plugins/packages.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { finishWith, modelOf, TEXT } from '../utils/answer-run.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { createTestApp } from '../utils/test-app.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';
const OTHER_MODEL = 'nemotron-lightning';
const LONG_ID = 'a'.repeat(20);
const LONG_NAME = 'b'.repeat(32);

/** An app that needs no login; installing one here never reaches it. */
const pkg = (id: string, names: string[]): PluginPackage => ({
  id,
  name: id,
  description: id,
  about: id,
  url: 'https://mcp.example.invalid/mcp',
  auth: 'none',
  authOrigins: [],
  tools: [{ name: 'search', label: 'Tìm', access: 'read' }],
  skills: names.map((name) => ({
    name,
    description: `does ${name}`,
    instructions: `STEPS-OF-${name}`,
  })),
});

describe.skipIf(!hasDb)('skills of a package in chat (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookie: string;
  let userId: string;
  let otherId: string;
  let conv: string;
  let model: MockLanguageModelV4;

  const post = (path: string, body: object) =>
    request(app.getHttpServer())
      .post(`/api${path}`)
      .set('Cookie', cookie)
      .send(body);
  const userMessage = (id: string = randomUUID()) => ({
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text: 'Trang họp' }],
  });
  const send = (over: Record<string, unknown> = {}) =>
    post('/chat', {
      conversationId: conv,
      isNew: true,
      modelId: MODEL,
      trigger: 'submit-message',
      message: userMessage(),
      ...over,
    });
  const install = (owner = userId, catalogId = 'notes', enabled = true) =>
    prisma.userPlugin.create({
      data: {
        userId: owner,
        catalogId,
        name: catalogId,
        enabled,
        tools: [],
        toolsAt: new Date(),
      },
    });
  const system = () =>
    model.doStreamCalls.at(-1)!.prompt.find((m) => m.role === 'system')
      ?.content as string | undefined;
  const question = () =>
    prisma.message.findFirstOrThrow({
      where: { conversationId: conv, role: 'user' },
    });
  const nothingStored = async () => {
    expect(await prisma.conversation.count()).toBe(0);
    expect(model.doStreamCalls).toHaveLength(0);
  };
  const NOT_FOUND = {
    code: 'VALIDATION_FAILED',
    fields: { skillId: 'SKILL_NOT_FOUND' },
  };

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookie = await registerUser(app, 'ps-a@example.com');
    await registerUser(app, 'ps-b@example.com');
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    userId = await idOf('ps-a@example.com');
    otherId = await idOf('ps-b@example.com');
    app
      .get(PackagesService)
      .overrideForTests([pkg('notes', ['tom-tat']), pkg(LONG_ID, [LONG_NAME])]);
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.userPlugin.deleteMany();
    conv = randomUUID();
    model = modelOf([...TEXT, finishWith(1, 1)]);
    app
      .get(ModelCatalog)
      .overrideForTests({ [MODEL]: model, [OTHER_MODEL]: model });
  });
  afterAll(async () => {
    await app.close();
  });

  it('copies the skill into the message and gives it to the model', async () => {
    await install();
    await send({ skillId: 'notes:tom-tat' }).expect(200);
    expect(system()).toContain('STEPS-OF-tom-tat');
    expect(system()).toContain('/notes:tom-tat');
    expect(await question()).toMatchObject({
      skillName: 'notes:tom-tat',
      skillInstructions: 'STEPS-OF-tom-tat',
    });
    const read = await request(app.getHttpServer())
      .get(`/api/conversations/${conv}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(read.body.messages[0].metadata).toEqual({
      skillName: 'notes:tom-tat',
    });
    expect(read.text).not.toContain('STEPS-OF');
  });

  it.each([
    ['not installed', 'notes:tom-tat', async () => {}],
    [
      'switched off',
      'notes:tom-tat',
      async () => {
        await install(userId, 'notes', false);
      },
    ],
    [
      'unknown in the package',
      'notes:other',
      async () => {
        await install();
      },
    ],
    [
      'of a package that is not there',
      'gone:tom-tat',
      async () => {
        await install(userId, 'gone');
      },
    ],
    [
      "of another user's app",
      'notes:tom-tat',
      async () => {
        await install(otherId);
      },
    ],
    [
      'malformed',
      'notes:',
      async () => {
        await install();
      },
    ],
  ])('400 for a skill %s, and nothing is stored', async (_, skillId, given) => {
    await given();
    const res = await send({ skillId }).expect(400);
    expect(res.body).toEqual(NOT_FOUND);
    await nothingStored();
  });

  it('lists the skills of an app without their instructions', async () => {
    const get = (path: string) =>
      request(app.getHttpServer())
        .get(`/api/plugins${path}`)
        .set('Cookie', cookie)
        .expect(200);
    const skills = [{ id: 'notes:tom-tat', description: 'does tom-tat' }];
    const { id } = await install();
    await install(userId, 'gone');

    const catalog = await get('/catalog');
    const installed = await get('');
    const one = await get(`/${id}`);

    expect(catalog.body.plugins).toContainEqual(
      expect.objectContaining({ id: 'notes', skills }),
    );
    expect(installed.body.plugins).toEqual([
      expect.objectContaining({ catalogId: 'gone', skills: [] }),
      expect.objectContaining({ catalogId: 'notes', skills }),
    ]);
    expect(one.body.plugin.skills).toEqual(skills);
    for (const { text } of [catalog, installed, one]) {
      expect(text).not.toContain('STEPS-OF');
    }
  });

  it('a retry keeps the copy after the app was removed', async () => {
    await install();
    const message = userMessage();
    await send({ skillId: 'notes:tom-tat', message }).expect(200);
    await prisma.message.deleteMany({ where: { role: 'assistant' } });
    await prisma.userPlugin.deleteMany();
    await send({ isNew: false, skillId: 'notes:tom-tat', message }).expect(200);
    expect(system()).toContain('STEPS-OF-tom-tat');
  });

  it('refuses it while two models are compared', async () => {
    await install();
    const res = await post('/chat/compare', {
      conversationId: conv,
      isNew: true,
      message: userMessage(),
      modelIds: [MODEL, OTHER_MODEL],
      skillId: 'notes:tom-tat',
    }).expect(400);
    expect(res.body).toEqual(NOT_FOUND);
    await nothingStored();
  });

  it('stores the longest id there can be', async () => {
    await install(userId, LONG_ID);
    const skillId = `${LONG_ID}:${LONG_NAME}`;
    await send({ skillId }).expect(200);
    expect((await question()).skillName).toBe(skillId);
  });
});
