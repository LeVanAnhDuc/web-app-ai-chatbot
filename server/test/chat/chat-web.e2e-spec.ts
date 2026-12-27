import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { McpClientService } from '../../src/modules/plugins/mcp-client.service.js';
import { WebToolsService } from '../../src/modules/web/web-tools.service.js';
import { callTool, finishTools, modelOf, steps } from '../utils/answer-run.js';
import type { Chunk } from '../utils/answer-run.js';
import {
  callsOf,
  concludes,
  startChatWithApps,
  wants,
} from '../utils/chat-apps.js';
import type { ChatWithApps } from '../utils/chat-apps.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);

const RESULTS =
  'Title: Giá vàng hôm nay\nURL: https://bao.example/gia-vang\nPublished: 2026-12-26\nHighlights:\n135 triệu\n\n' +
  'Title: Bài dài\nURL: https://dai.example/\nHighlights:\n' +
  'x'.repeat(20_000);

const search = (query = 'giá vàng', id = 's1'): Chunk[] => [
  callTool(id, JSON.stringify({ query }), 'web_search'),
  finishTools(10, 5),
];
const read = (url: string, id = 'r1'): Chunk[] => [
  callTool(id, JSON.stringify({ url }), 'web_read'),
  finishTools(10, 5),
];

describe.skipIf(!hasDb)('web search (e2e)', () => {
  let chat: ChatWithApps;
  let exa: Awaited<ReturnType<typeof startFakeMcp>>;
  const exaDoes = (
    find: FakeTool['run'] = () => RESULTS,
    open: FakeTool['run'] = () =>
      '# Giá vàng\nURL: https://bao.example/gia-vang\n\nNội dung',
  ) =>
    exa.setTools(
      [
        { name: 'web_search_exa', run: find },
        { name: 'web_fetch_exa', run: open },
      ].map((t) => ({ ...t, description: 'x', inputSchema: {} })),
    );
  const toolsOf = (model: MockLanguageModelV4, call = 0) =>
    (model.doStreamCalls[call]!.tools ?? []).map((t) => t.name);
  const systemOf = (model: MockLanguageModelV4) =>
    JSON.stringify(model.doStreamCalls[0]!.prompt[0]);
  const stored = () =>
    chat.prisma.conversation.findUniqueOrThrow({ where: { id: chat.conv } });

  beforeAll(async () => {
    chat = await startChatWithApps();
    exa = await startFakeMcp();
    chat.app.get(WebToolsService).overrideForTests(exa.url);
  });
  beforeEach(async () => {
    await chat.reset();
    exa.calls.length = 0;
    exaDoes();
  });
  const mcp = () =>
    chat.app.get(McpClientService) as unknown as { timeoutMs: number };
  afterEach(() => {
    mcp().timeoutMs = 30_000;
  });
  afterAll(async () => {
    await exa.close();
    await chat.close();
  });

  it('searches, shows the step and tells the model how to use it', async () => {
    const model = chat.useModel(steps(search(), concludes('135 triệu')));
    await chat.ask({ webSearch: true }).expect(200);
    expect(toolsOf(model)).toEqual(
      expect.arrayContaining(['web_search', 'web_read', 'alpha__search']),
    );
    expect(systemOf(model)).toMatch(/Today is \w+,? \d+ \w+ \d{4}\./);
    expect(exa.calls).toMatchObject([
      { name: 'web_search_exa', args: { query: 'giá vàng', numResults: 6 } },
    ]);
    const [call] = callsOf((await chat.answer()).parts);
    expect(call).toMatchObject({
      state: 'output-available',
      toolMetadata: { pluginId: 'web', plugin: 'Tìm web', access: 'read' },
    });
    const output = String(call!.state === 'output-available' && call!.output);
    expect(output).toContain('https://bao.example/gia-vang');
    expect(output).toContain('https://dai.example/');
    expect(output.length).toBeLessThan(3_000);
  });

  it('is off unless it is asked for, and remembered by the conversation', async () => {
    const off = chat.useModel(modelOf(concludes()));
    await chat.ask().expect(200);
    expect(toolsOf(off)).not.toContain('web_search');
    expect(systemOf(off)).not.toContain('web_search');

    chat.useModel(modelOf(concludes()));
    await chat.next({ webSearch: true }).expect(200);
    const page = await chat.get(`/conversations/${chat.conv}`).expect(200);
    expect((page.body as { webSearch: boolean }).webSearch).toBe(true);

    const kept = chat.useModel(modelOf(concludes()));
    await chat.next().expect(200);
    expect(toolsOf(kept)).toContain('web_search');

    const again = chat.useModel(modelOf(concludes()));
    await chat.next({ webSearch: false }).expect(200);
    expect(toolsOf(again)).not.toContain('web_search');
    expect((await stored()).webSearch).toBe(false);
  });

  it('reads what a search of an earlier turn found, and what the user typed', async () => {
    chat.useModel(steps(search(), concludes()));
    await chat.ask({ webSearch: true }).expect(200);
    chat.useModel(
      steps(
        read('https://www.bao.example/gia-vang/'),
        read('https://go.example/a', 'r2'),
        concludes(),
      ),
    );
    await chat
      .next({ message: chat.question('Đọc go.example/a giúp tôi') })
      .expect(200);
    expect(exa.calls.slice(1)).toMatchObject([
      { args: { urls: ['https://www.bao.example/gia-vang/'] } },
      { args: { urls: ['https://go.example/a'] } },
    ]);
  });

  it('refuses an address that nobody gave', async () => {
    chat.useModel(
      steps(
        search(),
        read('https://bao.example/gia-vang?secret=chuyen-rieng'),
        read('file:///etc/passwd', 'r2'),
        concludes(),
      ),
    );
    await chat.ask({ webSearch: true }).expect(200);
    expect(exa.calls).toHaveLength(1);
    const calls = callsOf((await chat.answer()).parts);
    expect(calls.map((c) => c.state)).toEqual([
      'output-available',
      'output-error',
      'output-error',
    ]);
  });

  it.each([
    ['reports an error', () => ({ isError: true as const, text: 'secret' })],
    ['does not answer', () => new Promise<string>(() => undefined)],
  ])('still answers when the search %s', async (_, run) => {
    mcp().timeoutMs = 300;
    exaDoes(run);
    const model = chat.useModel(steps(search(), concludes('Không tìm được.')));
    await chat.ask({ webSearch: true }).expect(200);
    const row = await chat.answer();
    expect(row.status).toBe('complete');
    expect(callsOf(row.parts)[0]).toMatchObject({ state: 'output-error' });
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).not.toContain(
      'secret',
    );
  });

  it('gives nothing to a chat-only model', async () => {
    const model = modelOf(concludes());
    chat.app
      .get(ModelCatalog)
      .overrideForTests({ 'gemini-3-1-flash-lite': model });
    await chat
      .ask({ webSearch: true, modelId: 'gemini-3-1-flash-lite' })
      .expect(200);
    expect(model.doStreamCalls[0]!.tools ?? []).toEqual([] as unknown[]);
    expect(systemOf(model)).not.toContain('web_search');
  });

  it('keeps the web after an approval', async () => {
    await chat.setRule('save', 'ask').expect(200);
    chat.useModel(steps(wants(['c1', 'save'])));
    await chat.ask({ webSearch: true }).expect(200);
    const model = chat.useModel(steps(search(), concludes()));
    await chat.approve(await chat.answer(), { c1: true }).expect(200);
    expect(toolsOf(model)).toContain('web_search');
    expect(exa.calls).toHaveLength(1);
  });

  it("does not tell of another user's conversation", async () => {
    chat.useModel(modelOf(concludes()));
    await chat.ask({ webSearch: true }).expect(200);
    await chat
      .post(
        '/chat',
        {
          conversationId: chat.conv,
          isNew: false,
          modelId: 'gemini-flash-lite',
          trigger: 'submit-message',
          message: chat.question(),
          webSearch: false,
        },
        chat.otherCookie,
      )
      .expect(404);
    expect((await stored()).webSearch).toBe(true);
  });
});
