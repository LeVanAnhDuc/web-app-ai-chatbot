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
import type { INestApplication } from '@nestjs/common';
import { MockLanguageModelV4 } from 'ai/test';
import type { AssistantMetadata } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { MODELS } from '../../src/modules/ai/models.config.js';
import { ChatService } from '../../src/modules/chat/chat.service.js';
import { FailedModels } from '../../src/modules/chat/failed-models.js';
import { error, finishWith, modelOf, say, TEXT } from '../utils/answer-run.js';
import { chunksOf, inBrowser } from '../utils/chat-apps.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { createTestApp } from '../utils/test-app.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);

const CHOSEN = 'gemini-flash-lite';
const SECOND = 'vaaya-deepseek-v4-1-flash';
const THIRD = 'nemotron-super-vl';

const answers = (text: string) => modelOf([...say(text), finishWith(10, 5)]);
const refuses = (status = 429) => modelOf([error(status)]);
const silent = () =>
  new MockLanguageModelV4({ doStream: () => new Promise(() => undefined) });

describe.skipIf(!hasDb)('another model stands in (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookie: string;
  let userId: string;
  let conv: string;
  let port: number;

  /** Every model is a mock: one that is not named fails the test when it is asked. */
  const useModels = (named: Record<string, MockLanguageModelV4>) => {
    const others = Object.fromEntries(
      MODELS.map(({ id }) => [id, refuses(418)] as const),
    );
    app.get(ModelCatalog).overrideForTests({ ...others, ...named });
  };
  const body = (over: object = {}) => ({
    conversationId: conv,
    isNew: true,
    modelId: CHOSEN,
    trigger: 'submit-message',
    fallback: true,
    message: {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'Xin chào' }],
    },
    ...over,
  });
  const send = (over: object = {}) =>
    request(app.getHttpServer())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send(body(over))
      .expect(200);
  const rows = () =>
    prisma.message.findMany({
      where: { conversationId: conv, role: 'assistant' },
    });
  const shown = async (sse: string) => {
    const message = await inBrowser(sse);
    return message.metadata as AssistantMetadata;
  };

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
      VAAYA_API_KEY: 'fake-vaaya-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookie = await registerUser(app, 'fallback@example.com');
    userId = (await prisma.user.findFirstOrThrow()).id;
    const server = app.getHttpServer() as http.Server;
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    conv = randomUUID();
    await prisma.usageDaily.deleteMany();
    await prisma.providerUsageDaily.deleteMany();
    await prisma.userModelLimit.deleteMany();
    app.get(FailedModels).forgetForTests();
  });
  afterEach(() => app.get(ChatService).setTimeoutsForTests());
  afterAll(() => app.close());

  it('answers with the next model, tells the browser and stores both', async () => {
    const second = answers('Chào bạn');
    useModels({ [CHOSEN]: refuses(), [SECOND]: second });
    const { text } = await send();

    const fallback = { from: CHOSEN, code: 'PROVIDER_RATE_LIMITED' };
    expect(await shown(text)).toEqual({ modelId: SECOND, fallback });
    expect(chunksOf(text).filter((c) => c.type === 'start')).toHaveLength(1);
    expect(chunksOf(text).some((c) => c.type === 'error')).toBe(false);
    expect(await rows()).toMatchObject([
      {
        modelId: SECOND,
        status: 'complete',
        errorCode: null,
        fallbackFrom: CHOSEN,
        fallbackCode: 'PROVIDER_RATE_LIMITED',
        parts: [{ type: 'text', text: 'Chào bạn' }],
      },
    ]);
    expect(second.doStreamCalls[0]!.prompt.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'text', text: 'Xin chào' }],
    });

    const page = await request(app.getHttpServer())
      .get(`/api/conversations/${conv}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(page.body.messages[1].metadata).toEqual({
      modelId: SECOND,
      status: 'complete',
      fallback,
    });
  });

  it('counts each model for itself, and the turn only once', async () => {
    useModels({ [CHOSEN]: refuses(503), [SECOND]: answers('ok') });
    await send();
    expect(await prisma.usageDaily.findMany()).toMatchObject([
      { modelId: SECOND, inputTokens: 10n, outputTokens: 5n, turns: 1 },
    ]);
    const requests = await prisma.providerUsageDaily.findMany({
      orderBy: { modelId: 'asc' },
      select: { modelId: true, requests: true },
    });
    expect(requests).toEqual([
      { modelId: CHOSEN, requests: 1 },
      { modelId: SECOND, requests: 1 },
    ]);
  });

  it('reports the model of the user when the third fails too', async () => {
    useModels({
      [CHOSEN]: refuses(429),
      [SECOND]: refuses(503),
      [THIRD]: refuses(500),
    });
    const { text } = await send();
    expect(chunksOf(text).at(-1)).toMatchObject({
      type: 'error',
      errorText: 'PROVIDER_RATE_LIMITED',
    });
    expect(await shown(text)).toEqual({ modelId: CHOSEN, fallback: null });
    expect(await rows()).toMatchObject([
      {
        modelId: CHOSEN,
        status: 'error',
        errorCode: 'PROVIDER_RATE_LIMITED',
        fallbackFrom: null,
      },
    ]);
  });

  it.each([
    ['it is not asked for', { fallback: false }],
    ['the request does not say', { fallback: undefined }],
  ])('stays with the chosen model when %s', async (_, over) => {
    const second = answers('no');
    useModels({ [CHOSEN]: refuses(), [SECOND]: second });
    const { text } = await send(over);
    expect(text).toContain('PROVIDER_RATE_LIMITED');
    expect(second.doStreamCalls).toHaveLength(0);
  });

  it('does not change models once there is text', async () => {
    const second = answers('no');
    useModels({ [CHOSEN]: modelOf([...TEXT, error(500)]), [SECOND]: second });
    await send();
    expect(second.doStreamCalls).toHaveLength(0);
    expect(await rows()).toMatchObject([{ modelId: CHOSEN, status: 'error' }]);
  });

  it('gives up on a silent model sooner, and the next one its own time', async () => {
    app.get(ChatService).setTimeoutsForTests({
      firstTextWithStandInMs: 60,
      firstTextMs: 5_000,
    });
    useModels({ [CHOSEN]: silent(), [SECOND]: answers('ok') });
    const { text } = await send();
    expect((await shown(text)).fallback?.code).toBe('PROVIDER_TIMEOUT');
    expect(await rows()).toMatchObject([{ status: 'complete' }]);
  });

  it('passes over a model the user has used up', async () => {
    await prisma.userModelLimit.create({
      data: { userId, modelId: SECOND, dailyTokens: 0 },
    });
    const second = answers('no');
    useModels({
      [CHOSEN]: refuses(),
      [SECOND]: second,
      [THIRD]: answers('ba'),
    });
    await send();
    expect(second.doStreamCalls).toHaveLength(0);
    expect(await rows()).toMatchObject([{ modelId: THIRD }]);
  });

  it('keeps the old answer when a regenerate fails with all of them', async () => {
    useModels({ [CHOSEN]: answers('cũ') });
    await send();
    useModels({});
    const again = { trigger: 'regenerate-message', message: undefined };
    await send({ isNew: false, ...again });
    expect(await rows()).toMatchObject([
      { status: 'complete', parts: [{ text: 'cũ' }] },
    ]);
    // And the one that stands in is not shown the answer it replaces.
    const second = answers('mới');
    useModels({ [SECOND]: second });
    app.get(FailedModels).forgetForTests();
    await send({ isNew: false, ...again });
    expect(JSON.stringify(second.doStreamCalls[0]!.prompt)).not.toContain('cũ');
    expect(await rows()).toMatchObject([{ parts: [{ text: 'mới' }] }]);
  });

  it('asks nobody else once the user has left', async () => {
    const second = silent();
    const third = answers('no');
    useModels({ [CHOSEN]: refuses(), [SECOND]: second, [THIRD]: third });
    const req = http.request({
      port,
      method: 'POST',
      path: '/api/chat',
      headers: { cookie, 'content-type': 'application/json' },
    });
    req.on('error', () => undefined);
    req.end(JSON.stringify(body()));
    await vi.waitFor(() => expect(second.doStreamCalls).toHaveLength(1), {
      timeout: 3_000,
    });
    req.destroy();
    await vi.waitFor(async () =>
      expect(await rows()).toMatchObject([
        { modelId: SECOND, status: 'stopped', fallbackFrom: CHOSEN },
      ]),
    );
    expect(third.doStreamCalls).toHaveLength(0);
  });
});
