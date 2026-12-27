import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { answerVersion } from '@ai-chatbot/shared';
import { readUIMessageStream, simulateReadableStream } from 'ai';
import type { DynamicToolUIPart, UIMessage, UIMessageChunk } from 'ai';
import type { MockLanguageModelV4 } from 'ai/test';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { McpClientService } from '../../src/modules/plugins/mcp-client.service.js';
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

/** An answer as a tab holds it: a row, or a message of the browser. */
interface Seen {
  id: string;
  parts: unknown;
}
const versionOf = ({ parts }: Seen) =>
  answerVersion(parts as Parameters<typeof answerVersion>[0]);

/** What the browser holds after the stream; `from` is the message it goes on in. */
export async function inBrowser(
  sse: string,
  from?: UIMessage,
): Promise<UIMessage> {
  let message = from;
  for await (const state of readUIMessageStream({
    message: from && structuredClone(from),
    stream: simulateReadableStream({
      chunks: chunksOf(sse),
      initialDelayInMs: null,
      chunkDelayInMs: null,
    }),
  })) {
    message = state;
  }
  return message!;
}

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
  const mcp = app.get(McpClientService) as unknown as { timeoutMs: number };
  const { timeoutMs } = mcp;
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

  const send = (method: 'get' | 'patch' | 'delete', path: string) =>
    request(server)[method](`/api${path}`).set('Cookie', cookie);

  const chat = {
    app,
    prisma,
    fake,
    userId,
    cookie,
    otherCookie,
    conv: '',
    pluginId: '',
    post,
    get: (path: string) => send('get', path),
    patch: (path: string, body: object) => send('patch', path).send(body),
    del: (path: string) => send('delete', path),

    /** Nothing said yet, `alpha` freshly installed; `run` is what its tools do. */
    async reset(run: FakeTool['run'] = () => 'ok') {
      await prisma.conversation.deleteMany();
      await prisma.userPlugin.deleteMany();
      await prisma.usageDaily.deleteMany();
      await prisma.providerUsageDaily.deleteMany();
      await prisma.userModelLimit.deleteMany();
      fake.calls.length = 0;
      mcp.timeoutMs = timeoutMs;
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
          skills: [],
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
    /** Until the next reset a call with `q` 'treo' gets no answer in time. */
    someHang() {
      mcp.timeoutMs = 300;
      chat.toolsDo((args) =>
        (args as { q?: string }).q === 'treo'
          ? new Promise(() => undefined)
          : 'ok',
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
    /** What a regenerate says of the answer it saw. */
    saw: (answer: Seen) => ({
      answerId: answer.id,
      answerVersion: versionOf(answer),
    }),
    versionsOf: (seen: Seen[]) =>
      Object.fromEntries(seen.map((a) => [a.id, versionOf(a)])),
    /** An edit of `target` by a tab that saw these answers after it. */
    edit: (target: string, seen: Seen[]) =>
      chat.next({
        replaceFrom: target,
        removes: seen.map(({ id }) => id),
        versions: chat.versionsOf(seen),
      }),
    /** Decides about the answer as it was in `seen`. */
    approve: (seen: Seen, decisions: Record<string, boolean>, as = cookie) =>
      post('/chat/approvals', chat.approval(seen, decisions), as),
    approval: (seen: Seen, decisions: Record<string, boolean>) => ({
      conversationId: chat.conv,
      messageId: seen.id,
      version: versionOf(seen),
      decisions: Object.entries(decisions).map(([toolCallId, approved]) => ({
        toolCallId,
        approved,
      })),
    }),
    /** Sends a request, hangs up once `until` says so, and gives what came. */
    async leave(
      path: string,
      body: object,
      until: Promise<unknown> | ((seen: string) => boolean),
    ): Promise<string> {
      let seen = '';
      await new Promise<void>((resolve) => {
        const req = http.request({
          port,
          method: 'POST',
          path: `/api${path}`,
          headers: { cookie, 'content-type': 'application/json' },
        });
        const watch = setInterval(() => {
          if (typeof until === 'function' && until(seen)) leave();
        }, 5);
        const leave = () => {
          clearInterval(watch);
          req.destroy();
          resolve();
        };
        req.on('error', () => undefined);
        req.on('response', (res) => {
          res.setEncoding('utf8');
          res.on('error', () => undefined);
          res.on('data', (text: string) => {
            seen += text;
          });
        });
        if (typeof until !== 'function') void until.then(leave);
        req.end(JSON.stringify(body));
      });
      return seen;
    },
    /** The newest message as a page shows it. */
    async loaded(): Promise<UIMessage> {
      const res = await request(server)
        .get(`/api/conversations/${chat.conv}`)
        .set('Cookie', cookie)
        .expect(200);
      return (res.body as { messages: UIMessage[] }).messages.at(-1)!;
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
