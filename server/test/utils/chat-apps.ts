import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { DynamicToolUIPart, UIMessageChunk } from 'ai';
import type { MockLanguageModelV4 } from 'ai/test';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { PackagesService } from '../../src/modules/plugins/packages.service.js';
import { callTool, finishTools, finishWith, say } from './answer-run.js';
import type { Chunk } from './answer-run.js';
import { resetDb } from './db.js';
import { startFakeMcp } from './fake-mcp.js';
import type { FakeTool } from './fake-mcp.js';
import { registerUser } from './register.js';
import { createTestApp } from './test-app.js';

export const MODEL = 'gemini-flash-lite';
export const OTHER_MODEL = 'nemotron-lightning';

/** The model wants these calls: `[id, tool, q]`. */
export const wants = (...calls: [string, string, string?][]): Chunk[] => [
  ...calls.map(([id, tool, q = 'cam']) =>
    callTool(id, JSON.stringify({ q }), `alpha__${tool}`),
  ),
  finishTools(10, 5),
];
export const concludes = (text = 'Xong.'): Chunk[] => [
  ...say(text),
  finishWith(10, 5),
];

const fakeTool = (name: string, run: FakeTool['run']): FakeTool => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
  run,
});

/** The chunks of a UI message stream. */
export const chunksOf = (sse: string) =>
  sse
    .split('\n')
    .filter((line) => line.startsWith('data: {'))
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk);

/** The tool steps of stored parts. */
export const callsOf = (parts: unknown) =>
  (parts as { type: string }[]).filter(
    (p): p is DynamicToolUIPart => p.type === 'dynamic-tool',
  );

/**
 * The server with one app, `alpha`, that reads (`search`), writes (`save`, `send`)
 * and deletes (`wipe`), and one conversation at a time, `conv`.
 */
export async function startChatWithApps() {
  const app: INestApplication = await createTestApp({
    GEMINI_API_KEY: 'fake-gemini-key-for-tests',
    OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
  });
  const prisma = app.get(PrismaService);
  const fake = await startFakeMcp();
  await resetDb(prisma);
  const cookie = await registerUser(app, 'approve-a@example.com');
  const otherCookie = await registerUser(app, 'approve-b@example.com');
  const { id: userId } = await prisma.user.findUniqueOrThrow({
    where: { email: 'approve-a@example.com' },
  });
  // A real socket, so a test can hang up.
  const server = app.getHttpServer() as http.Server;
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;

  const post = (path: string, body: object, as = cookie) =>
    request(server).post(`/api${path}`).set('Cookie', as).send(body);

  const chat = {
    app,
    prisma,
    fake,
    userId,
    otherCookie,
    conv: '',
    pluginId: '',
    post,

    /** Nothing said yet, `alpha` freshly installed; `run` is what its tools do. */
    async reset(run: FakeTool['run'] = () => 'ok') {
      await prisma.conversation.deleteMany();
      await prisma.userPlugin.deleteMany();
      await prisma.usageDaily.deleteMany();
      await prisma.providerUsageDaily.deleteMany();
      await prisma.userModelLimit.deleteMany();
      fake.calls.length = 0;
      const tools = [
        { name: 'search', label: 'Tìm', access: 'read' as const },
        { name: 'save', label: 'Lưu', access: 'write' as const },
        { name: 'send', label: 'Gửi', access: 'write' as const },
        { name: 'wipe', label: 'Xoá', access: 'delete' as const },
      ];
      app.get(PackagesService).overrideForTests([
        {
          id: 'alpha',
          name: 'ALPHA',
          description: 'alpha',
          about: 'alpha',
          url: fake.url,
          auth: 'none',
          authOrigins: [],
          tools,
        },
      ]);
      const offered = tools.map(({ name }) => fakeTool(name, run));
      fake.setTools(offered);
      const row = await prisma.userPlugin.create({
        data: {
          userId,
          catalogId: 'alpha',
          name: 'ALPHA',
          tools: offered.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema: inputSchema as object,
          })),
          toolsAt: new Date(),
        },
      });
      chat.pluginId = row.id;
      chat.conv = randomUUID();
    },
    /** What the tools of the app do from now on. */
    toolsDo(run: FakeTool['run']) {
      fake.setTools(
        ['search', 'save', 'send', 'wipe'].map((name) => fakeTool(name, run)),
      );
    },
    useModel(model: MockLanguageModelV4, other?: MockLanguageModelV4) {
      app.get(ModelCatalog).overrideForTests({
        [MODEL]: model,
        ...(other && { [OTHER_MODEL]: other }),
      });
      return model;
    },
    setRule: (tool: string, rule: string) =>
      request(server)
        .put(`/api/plugins/${chat.pluginId}/tools/${tool}`)
        .set('Cookie', cookie)
        .send({ rule }),

    question: (text = 'Hỏi') => ({
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text }],
    }),
    /** The first message. */
    ask: (over: object = {}) =>
      post('/chat', {
        conversationId: chat.conv,
        isNew: true,
        modelId: MODEL,
        trigger: 'submit-message',
        message: chat.question(),
        ...over,
      }),
    next: (over: object = {}) => chat.ask({ isNew: false, ...over }),
    again: (over: object = {}) =>
      chat.next({ trigger: 'regenerate-message', message: undefined, ...over }),
    approve: (
      messageId: string,
      decisions: Record<string, boolean>,
      as = cookie,
    ) => post('/chat/approvals', chat.approval(messageId, decisions), as),
    approval: (messageId: string, decisions: Record<string, boolean>) => ({
      conversationId: chat.conv,
      messageId,
      decisions: Object.entries(decisions).map(([toolCallId, approved]) => ({
        toolCallId,
        approved,
      })),
    }),
    /** Sends a request and hangs up once `until` resolves. */
    async leave(path: string, body: object, until: Promise<unknown>) {
      const req = http.request({
        port,
        method: 'POST',
        path: `/api${path}`,
        headers: { cookie, 'content-type': 'application/json' },
      });
      req.on('error', () => undefined);
      req.on('response', (res) => res.on('error', () => undefined).resume());
      req.end(JSON.stringify(body));
      await until;
      req.destroy();
    },

    answers: () =>
      prisma.message.findMany({
        where: { conversationId: chat.conv, role: 'assistant' },
        orderBy: { seq: 'asc' },
      }),
    /** The only answer. */
    async answer() {
      const rows = await chat.answers();
      if (rows.length !== 1) throw new Error(`${rows.length} answers`);
      return rows[0]!;
    },
    async counted() {
      const [user] = await prisma.usageDaily.findMany();
      const [provider] = await prisma.providerUsageDaily.findMany();
      return { turns: user?.turns, requests: provider?.requests };
    },
    async close() {
      await fake.close();
      await app.close();
    },
  };
  return chat;
}

export type ChatWithApps = Awaited<ReturnType<typeof startChatWithApps>>;
