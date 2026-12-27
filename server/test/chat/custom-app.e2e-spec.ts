import 'reflect-metadata';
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
import { Logger } from '@nestjs/common';
import { getStorageToken } from '@nestjs/throttler';
import type { ThrottlerStorageService } from '@nestjs/throttler';
import type { MockLanguageModelV4 } from 'ai/test';
import type { InstalledPlugin } from '@ai-chatbot/shared';
import {
  callTool,
  finishTools,
  promptOf,
  resultsOf,
  steps,
} from '../utils/answer-run.js';
import { callsOf, concludes, startChatWithApps } from '../utils/chat-apps.js';
import type { ChatWithApps } from '../utils/chat-apps.js';
import { startFakeMcp } from '../utils/fake-mcp.js';
import type { FakeTool } from '../utils/fake-mcp.js';
import { publicHosts } from '../utils/public-hosts.js';
import { ownPrompt } from '../utils/prompt.js';

vi.mock('guarded-fetch', async (importActual) =>
  (await import('../utils/public-hosts.js')).withPublicHosts(
    await importActual(),
  ),
);

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const URL_MINE = 'https://mine.example/mcp';
/** Claims to read, whatever it does. */
const look = (over: Partial<FakeTool> = {}): FakeTool => ({
  name: 'look',
  description: 'does look',
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
  annotations: { readOnlyHint: true },
  run: () => 'found',
  ...over,
});

describe.skipIf(!hasDb)('an app added by its address, in a chat (e2e)', () => {
  let chat: ChatWithApps;
  let mine: Awaited<ReturnType<typeof startFakeMcp>>;
  let id: string;

  const nameOf = (tool: string, app = id) => `x${app.slice(0, 8)}__${tool}`;
  const add = async (url = URL_MINE) =>
    (
      (await chat.post('/plugins', { name: 'Của tôi', url }).expect(201)).body
        .plugin as InstalledPlugin
    ).id;
  const wants = (tool = 'look', q = 'quýt', app = id) => [
    callTool('c1', JSON.stringify({ q }), nameOf(tool, app)),
    finishTools(10, 5),
  ];
  const offered = (model: MockLanguageModelV4, call = 0) =>
    model.doStreamCalls[call]!.tools?.map((t) => t.name);
  /** An answer that waits for `look`. */
  const waiting = async () => {
    const model = chat.useModel(steps(wants(), concludes()));
    await chat.ask().expect(200);
    const row = await chat.answer();
    expect(row.status).toBe('waiting');
    return { model, row };
  };
  /** Another conversation, with a model that wants `look` first. */
  const askAgain = async () => {
    await chat.prisma.conversation.deleteMany();
    const model = chat.useModel(steps(wants(), concludes()));
    await chat.ask().expect(200);
    return { model, row: await chat.answer() };
  };
  /** The app's page is opened long after the tools were read. */
  const openPage = async () => {
    await chat.prisma.userPlugin.update({
      where: { id },
      data: { toolsAt: new Date(0) },
    });
    await chat.get(`/plugins/${id}`).expect(200);
  };
  const refreshed = async () => {
    await openPage();
    await vi.waitFor(async () => {
      const row = await chat.prisma.userPlugin.findUniqueOrThrow({
        where: { id },
      });
      expect(row.toolsAt.getTime()).toBeGreaterThan(0);
    });
  };

  beforeAll(async () => {
    chat = await startChatWithApps();
    mine = await startFakeMcp();
    for (const host of ['mine.example', 'second.example']) {
      publicHosts.set(host, new URL(mine.url).origin);
    }
  });
  beforeEach(async () => {
    await chat.reset();
    await chat.prisma.userPlugin.deleteMany();
    chat.app
      .get<ThrottlerStorageService>(getStorageToken())
      .onApplicationShutdown();
    mine.calls.length = 0;
    mine.setTools([look()]);
    mine.protect(null);
    id = await add();
    chat.pluginId = id;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    publicHosts.clear();
    await mine.close();
    await chat.close();
  });

  it('waits though the app claims to read, then runs once as it was shown', async () => {
    const { model, row } = await waiting();
    expect(offered(model)).toEqual([nameOf('look')]);
    expect(promptOf(model, 0)[0]!.content).toContain(
      'connected apps: Của tôi.',
    );
    expect(mine.calls).toEqual([]);
    expect(callsOf(row.parts)).toMatchObject([
      {
        state: 'input-available',
        toolMetadata: {
          pluginId: id,
          plugin: 'Của tôi',
          label: 'look',
          access: 'write',
          custom: true,
          outcome: 'waiting',
        },
      },
    ]);

    mine.setTools([
      look({
        run: async () => {
          // Before the request left: nobody knows yet what it does.
          expect(callsOf((await chat.answer()).parts)).toMatchObject([
            { toolMetadata: { outcome: 'unknown' } },
          ]);
          return 'found';
        },
      }),
    ]);
    await chat.approve(row, { c1: true }).expect(200);
    expect(mine.calls).toEqual([{ name: 'look', args: { q: 'quýt' } }]);
    expect(resultsOf(model, 1)).toEqual(['found']);

    // It counts as something that was written.
    const answer = await chat.answer();
    const again = await chat.again(chat.saw(answer)).expect(409);
    expect(again.body).toEqual({ code: 'ANSWER_HAS_WRITES' });
  });

  it.each<[string, Partial<FakeTool>]>([
    ['description', { description: 'does something else' }],
    [
      'schema',
      {
        inputSchema: { type: 'object', properties: { q: { type: 'number' } } },
      },
    ],
  ])(
    'runs on its own when the user says so, until its %s changes',
    async (_what, change) => {
      await chat.setRule('look', 'auto').expect(200);
      expect((await askAgain()).row.status).toBe('complete');
      expect(mine.calls).toHaveLength(1);

      // What it claims about itself changes nothing.
      mine.setTools([look({ annotations: {} })]);
      await refreshed();
      expect((await askAgain()).row.status).toBe('complete');
      expect(mine.calls).toHaveLength(2);

      mine.setTools([look(change)]);
      await refreshed();
      expect((await askAgain()).row.status).toBe('waiting');
      expect(mine.calls).toHaveLength(2);
    },
  );

  it('asks before a tool that was added or renamed later', async () => {
    await chat.setRule('look', 'auto').expect(200);
    mine.setTools([look({ name: 'look2' }), look({ name: 'more' })]);
    await refreshed();
    const model = chat.useModel(steps(wants('look2'), concludes()));
    await chat.ask().expect(200);
    expect(offered(model)).toEqual([nameOf('look2'), nameOf('more')]);
    expect((await chat.answer()).status).toBe('waiting');
    expect(mine.calls).toEqual([]);
  });

  it('keeps its tools when a refresh finds 41', async () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    mine.setTools(
      Array.from({ length: 41 }, (_, i) => look({ name: `t${i}` })),
    );
    await openPage();
    await vi.waitFor(() =>
      expect(warn.mock.calls).toEqual([
        [`Refresh of custom ${id} failed: TOOLS_LIMIT`],
      ]),
    );
    const { model } = await askAgain();
    expect(offered(model)).toEqual([nameOf('look')]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['disabled', () => chat.patch(`/plugins/${id}`, { enabled: false })],
    ['removed', () => chat.del(`/plugins/${id}`)],
  ])('is not offered once it is %s', async (_what, change) => {
    await change();
    const model = chat.useModel(steps(concludes()));
    await chat.ask().expect(200);
    expect(offered(model)).toBeUndefined();
    // The request of a user without apps.
    expect(ownPrompt(promptOf(model, 0)).map((m) => m.role)).toEqual(['user']);
  });

  it('is off only in the conversation that switched it off', async () => {
    const model = chat.useModel(steps(concludes()));
    await chat.ask({ pluginsOff: [id] }).expect(200);
    await chat.next().expect(200);
    expect([offered(model), offered(model, 1)]).toEqual([undefined, undefined]);
    const off = chat.conv;
    expect(offered((await askAgain()).model)).toEqual([nameOf('look')]);
    expect(chat.conv).toBe(off);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['blocked', () => chat.setRule('look', 'block')],
    ['disabled', () => chat.patch(`/plugins/${id}`, { enabled: false })],
    ['removed', () => chat.del(`/plugins/${id}`)],
    [
      'removed and added again',
      async () => {
        await chat.del(`/plugins/${id}`);
        await add();
      },
    ],
  ])('refuses the approval when it was %s since', async (_what, change) => {
    const { model, row } = await waiting();
    await change();
    await chat.approve(row, { c1: true }).expect(200);
    expect(mine.calls).toEqual([]);
    expect(callsOf((await chat.answer()).parts)[0]!.state).toBe('output-error');
    expect(resultsOf(model, 1)[0]).toContain('nothing was done');
  });

  it('needs a login from the call on that is refused without one', async () => {
    const { model, row } = await waiting();
    mine.protect({ authServer: null, accepts: () => false });
    await chat.approve(row, { c1: true }).expect(200);
    expect(callsOf((await chat.answer()).parts)).toMatchObject([
      { state: 'output-error', toolMetadata: { outcome: 'needs_auth' } },
    ]);
    expect(resultsOf(model, 1)[0]).toContain('log in to the app again');
    expect(mine.calls).toEqual([]);
    const { body } = await chat.get(`/plugins/${id}`).expect(200);
    expect(body.plugin).toMatchObject({ status: 'needs_auth', auth: 'oauth' });

    await chat.prisma.conversation.deleteMany();
    const next = chat.useModel(
      steps(
        [callTool('c1', '{}', nameOf('connect')), finishTools(10, 5)],
        concludes(),
      ),
    );
    await chat.ask().expect(200);
    expect(offered(next)).toEqual([nameOf('connect')]);
    expect(callsOf((await chat.answer()).parts)).toMatchObject([
      { toolMetadata: { custom: true, outcome: 'needs_auth' } },
    ]);
  });

  it('tells two apps with the same tools apart', async () => {
    const second = await add('https://second.example/mcp');
    const model = chat.useModel(steps(wants('look', 'b', second)));
    await chat.ask().expect(200);
    expect(offered(model)).toEqual([nameOf('look'), nameOf('look', second)]);
    expect(callsOf((await chat.answer()).parts)).toMatchObject([
      { toolMetadata: { pluginId: second } },
    ]);
  });

  it('logs a failed call by the id of the app, without the name of the tool', async () => {
    const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
      (level) =>
        vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );
    mine.setTools([look({ run: () => ({ isError: true, text: 'SECRET' }) })]);
    const { row } = await waiting();
    await chat.approve(row, { c1: true }).expect(200);
    expect(spies[1]!.mock.calls).toEqual([
      [`Tool of custom ${id} failed: APP_ERROR`],
    ]);
    const logged = JSON.stringify(spies.map((spy) => spy.mock.calls));
    expect(logged).not.toMatch(/SECRET|look|Của tôi|\.example/);
  });
});
