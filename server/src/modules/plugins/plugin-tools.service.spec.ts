import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { JSONSchema7, ToolSet } from 'ai';
import { TURN_TOOLS_MAX } from '@ai-chatbot/shared';
import type { ToolRule } from '@ai-chatbot/shared';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { PluginCallError } from './mcp-client.service.js';
import type { McpClientService } from './mcp-client.service.js';
import { packageSource } from './app-source.js';
import type { AppSource } from './app-source.js';
import type { PluginPackage, ToolAccess } from './package-loader.js';
import type { PackagesService } from './packages.service.js';
import { modelToolName, PluginToolsService } from './plugin-tools.service.js';
import type { PluginAuthService } from './plugin-auth.service.js';
import type { PluginsService } from './plugins.service.js';
import { ToolFailure } from './tool-failure.js';
import { fingerprintOf } from './tool-rules.js';

const HOUR = 60 * 60 * 1000;

const pkg = (
  id: string,
  tools: string[],
  access: ToolAccess = 'read',
): PluginPackage => ({
  id,
  name: id.toUpperCase(),
  description: '',
  about: '',
  url: `https://${id}.example/mcp`,
  auth: 'none',
  authOrigins: [],
  skills: [],
  tools: tools.map((name) => ({ name, label: `Nhãn ${name}`, access })),
});
const definition = (name: string) => ({
  name,
  description: `does ${name}`,
  inputSchema: {
    type: 'object',
    properties: { q: { type: 'string' } },
  } satisfies JSONSchema7,
});
interface Stored {
  status?: 'ready' | 'needs_auth';
  toolRules?: { toolName: string; rule: ToolRule; fingerprint: string }[];
}
const row = (
  catalogId: string,
  tools: string[],
  ageMs = 0,
  { status = 'ready', toolRules = [] }: Stored = {},
) => ({
  id: `row-${catalogId}`,
  catalogId,
  status,
  toolRules,
  tools: tools.map(definition),
  toolsAt: new Date(Date.now() - ageMs),
});

/** A rule given to the tool `as` it was. */
const ruled = (
  access: ToolAccess,
  toolName: string,
  rule: ToolRule,
  as = toolName,
): Stored => ({
  toolRules: [
    { toolName, rule, fingerprint: fingerprintOf(access, definition(as)) },
  ],
});

function setup(
  packages: PluginPackage[],
  rows: ReturnType<typeof row>[],
  conversation: object | null = null,
) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const findFirst = vi.fn().mockResolvedValue(conversation);
  const callTool = vi.fn<McpClientService['callTool']>();
  const refreshTools = vi.fn();
  const refused = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn<(rejected?: string) => Promise<string>>();
  const service = new PluginToolsService(
    {
      userPlugin: { findMany },
      conversation: { findFirst },
    } as unknown as PrismaService,
    {
      list: () => packages,
      find: (id: string) => packages.find((p) => p.id === id) ?? null,
    } as unknown as PackagesService,
    { refreshTools } as unknown as PluginsService,
    { callTool } as unknown as McpClientService,
    {
      target: (_id: string, { url, auth }: AppSource) =>
        auth === 'none' ? { url } : { url, token },
      refused,
    } as unknown as PluginAuthService,
  );
  return {
    service,
    findMany,
    findFirst,
    callTool,
    refreshTools,
    refused,
    token,
  };
}

const execute = (
  tools: ToolSet,
  name: string,
  input: unknown,
  signal?: AbortSignal,
) =>
  Promise.resolve(
    tools[name]!.execute!(input, {
      toolCallId: 'c1',
      messages: [],
      abortSignal: signal ?? new AbortController().signal,
      context: {},
    }),
  );

const failureOf = async (work: Promise<unknown>): Promise<ToolFailure> => {
  const error: unknown = await work.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ToolFailure);
  // The model is told exactly the message.
  expect(String(error)).toBe((error as ToolFailure).message);
  return error as ToolFailure;
};

describe('modelToolName', () => {
  it('joins the package and the tool', () => {
    expect(modelToolName('deepwiki', 'read-wiki_2')).toBe(
      'deepwiki__read-wiki_2',
    );
  });

  it('keeps exactly 64 characters and hashes 65', () => {
    const fits = modelToolName('p', 'a'.repeat(61));
    expect(fits).toBe(`p__${'a'.repeat(61)}`);
    const cut = modelToolName('p', 'a'.repeat(62));
    expect(cut).toMatch(/^p__a+_[0-9a-f]{8}$/);
    expect(cut).toHaveLength(64);
  });

  it('stays unique and stable when it is changed or cut', () => {
    const long = 'x'.repeat(80);
    const names = ['a.b', 'a/b', 'a_b', 'tìm', `${long}1`, `${long}2`].map(
      (tool) => modelToolName('p', tool),
    );
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(modelToolName('p', 'a.b')).toBe(names[0]);
  });
});

describe('PluginToolsService.forTurn', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is undefined without an app, after one query', async () => {
    const t = setup([pkg('wiki', ['look'])], []);
    expect(await t.service.forTurn('u', 'c')).toBeUndefined();
    expect(t.findMany).toHaveBeenCalledTimes(1);
  });

  it('offers only tools both in the package and in the stored definitions', async () => {
    const t = setup(
      [pkg('wiki', ['look', 'gone']), pkg('docs', ['lost'])],
      [row('wiki', ['look', 'wipe']), row('docs', ['other'])],
    );
    const turn = await t.service.forTurn('u', 'c');
    expect(Object.keys(turn!.tools)).toEqual(['wiki__look']);
    // An app without a tool to offer is not announced.
    expect(turn!.names).toEqual(['WIKI']);
  });

  it('is undefined when no app has a tool left', async () => {
    const t = setup([pkg('wiki', ['look'])], [row('wiki', ['wipe'])]);
    expect(await t.service.forTurn('u', 'c')).toBeUndefined();
  });

  it('describes the tool as the app does and its step as the package does', async () => {
    const t = setup([pkg('wiki', ['look'])], [row('wiki', ['look'])]);
    const { tools } = (await t.service.forTurn('u', 'c'))!;
    expect(tools.wiki__look).toMatchObject({
      type: 'dynamic',
      description: 'does look',
      inputSchema: { jsonSchema: definition('look').inputSchema },
      metadata: {
        pluginId: 'row-wiki',
        plugin: 'WIKI',
        label: 'Nhãn look',
        access: 'read',
      },
    });
    expect(tools.wiki__look!.metadata).not.toHaveProperty('custom');
  });

  it('allows 64 tools and refuses 65, refreshing nothing', async () => {
    const names = Array.from({ length: TURN_TOOLS_MAX }, (_, i) => `t${i}`);
    const fits = setup([pkg('wiki', names)], [row('wiki', names)]);
    const turn = await fits.service.forTurn('u', 'c');
    expect(Object.keys(turn!.tools)).toHaveLength(64);

    const over = setup(
      [pkg('wiki', names), pkg('docs', ['one'])],
      [row('wiki', names, 25 * HOUR), row('docs', ['one'])],
    );
    await expect(over.service.forTurn('u', 'c')).rejects.toMatchObject({
      status: 400,
      response: { code: 'PLUGIN_TOO_MANY_TOOLS' },
    });
    expect(over.refreshTools).not.toHaveBeenCalled();
  });

  it('reads pluginsOff only for a conversation that does not exist', async () => {
    const packages = [pkg('wiki', ['look']), pkg('docs', ['find'])];
    const rows = [row('wiki', ['look']), row('docs', ['find'])];
    const fresh = setup(packages, rows);
    const off = ['ROW-WIKI'];
    expect((await fresh.service.forTurn('u', 'c', off))!.names).toEqual([
      'DOCS',
    ]);
    const existing = setup(packages, rows, { id: 'c' });
    expect((await existing.service.forTurn('u', 'c', off))!.names).toEqual([
      'WIKI',
      'DOCS',
    ]);
  });

  // Two first messages at once: the other one may create the conversation, with
  // its switches, right after the apps were read.
  it('looks for the conversation before it reads the apps', async () => {
    const t = setup([pkg('wiki', ['look'])], [row('wiki', ['look'])]);
    await t.service.forTurn('u', 'c', ['row-wiki']);
    expect(t.findFirst.mock.invocationCallOrder[0]).toBeLessThan(
      t.findMany.mock.invocationCallOrder[0]!,
    );
  });

  it('refreshes definitions older than 24 hours only', async () => {
    const wiki = pkg('wiki', ['look']);
    const t = setup(
      [wiki, pkg('docs', ['find'])],
      [row('wiki', ['look'], 25 * HOUR), row('docs', ['find'], 23 * HOUR)],
    );
    await t.service.forTurn('u', 'c');
    expect(t.refreshTools.mock.calls).toEqual([
      ['row-wiki', packageSource(wiki)],
    ]);
  });

  describe('running a tool', () => {
    const ready = async () => {
      const t = setup([pkg('wiki', ['look'])], [row('wiki', ['look'])]);
      const { tools } = (await t.service.forTurn('u', 'c'))!;
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      return { ...t, tools, warn };
    };

    it('calls the app under its own name with the signal of the call', async () => {
      const t = await ready();
      t.callTool.mockResolvedValue('found');
      const { signal } = new AbortController();
      expect(await execute(t.tools, 'wiki__look', { q: 'a' }, signal)).toBe(
        'found',
      );
      expect(t.callTool).toHaveBeenCalledExactlyOnceWith(
        { url: 'https://wiki.example/mcp' },
        'look',
        { q: 'a' },
        signal,
        expect.any(Function),
      );
    });

    it.each([
      [new PluginCallError('TIMEOUT', 'too slow'), 'too slow', 'TIMEOUT'],
      [new PluginCallError('APP_ERROR', 'No page X'), 'No page X', 'APP_ERROR'],
      [
        new PluginCallError('APP_ERROR', ''),
        'the app reported an error',
        'APP_ERROR',
      ],
      [new Error('SECRET inside'), 'the tool could not be run', 'UNKNOWN'],
    ])('fails with safe text only: %s', async (error, text, code) => {
      const t = await ready();
      t.callTool.mockRejectedValue(error);
      const thrown: unknown = await execute(t.tools, 'wiki__look', {
        q: 'ARG',
      }).catch((e: unknown) => e);
      expect(String(thrown)).toBe(text);
      expect(t.warn.mock.calls).toEqual([
        [`Tool look of wiki failed: ${code}`],
      ]);
    });

    it('passes a stop on without logging it as a failure', async () => {
      const t = await ready();
      const abort = new AbortController();
      abort.abort('stopped');
      t.callTool.mockRejectedValue('stopped');
      await expect(
        execute(t.tools, 'wiki__look', {}, abort.signal),
      ).rejects.toBe('stopped');
      expect(t.warn).not.toHaveBeenCalled();
    });
  });

  describe('rights', () => {
    beforeEach(() => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    const turnOf = async (
      access: ToolAccess,
      stored?: Stored,
      askForWrites?: boolean,
    ) => {
      const t = setup(
        [pkg('wiki', ['look'], access)],
        [row('wiki', ['look'], 0, stored)],
      );
      t.callTool.mockResolvedValue('done');
      const turn = await t.service.forTurn('u', 'c', undefined, {
        askForWrites,
      });
      return { ...t, turn: turn!, tool: turn!.tools.wiki__look! };
    };

    it.each<[ToolAccess, ToolRule | undefined, boolean, boolean]>([
      ['read', undefined, false, true],
      ['write', undefined, false, false],
      ['delete', undefined, false, false],
      ['read', 'ask', false, false],
      ['write', 'auto', false, true],
      // Regenerating: only reads still run on their own.
      ['read', undefined, true, true],
      ['read', 'auto', true, true],
      ['write', 'auto', true, false],
      ['delete', 'auto', true, false],
    ])(
      '%s with rule %s, askForWrites %s: runs on its own %s',
      async (access, rule, askForWrites, runs) => {
        const { tool, turn } = await turnOf(
          access,
          rule && ruled(access, 'look', rule),
          askForWrites,
        );
        expect(typeof tool.execute).toBe(runs ? 'function' : 'undefined');
        expect(tool.metadata).toMatchObject({ access });
        expect(turn.names).toEqual(['WIKI']);
      },
    );

    it('asks again once the tool is not what the user allowed', async () => {
      const { tool } = await turnOf(
        'write',
        ruled('write', 'look', 'auto', 'other'),
      );
      expect(tool.execute).toBeUndefined();
    });

    it.each([false, true])(
      'lists a blocked tool that never runs, askForWrites %s',
      async (askForWrites) => {
        const t = await turnOf(
          'write',
          ruled('write', 'look', 'block'),
          askForWrites,
        );
        const failure = await failureOf(
          execute(t.turn.tools, 'wiki__look', {}),
        );
        expect(failure.outcome).toBe('blocked');
        expect(failure.message).toContain('blocked');
        // Known from the start: nothing has to be stored before such a call.
        expect(t.turn.tools.wiki__look!.metadata).toMatchObject({
          access: 'write',
          outcome: 'blocked',
        });
        expect(t.callTool).not.toHaveBeenCalled();
      },
    );
  });

  describe('an app that needs a login', () => {
    const lost: Stored = { status: 'needs_auth' };

    it('offers one tool of ours in place of its own', async () => {
      const t = setup(
        [pkg('docs', ['find']), pkg('wiki', ['look', 'save'])],
        [row('docs', ['find']), row('wiki', ['look', 'save'], 25 * HOUR, lost)],
      );
      const turn = (await t.service.forTurn('u', 'c'))!;
      expect(turn).toMatchObject({ names: ['DOCS'], lost: ['WIKI'] });
      expect(Object.keys(turn.tools)).toEqual(['docs__find', 'wiki__connect']);
      const tool = turn.tools.wiki__connect!;
      expect(tool.description).toContain('WIKI');
      expect(tool.metadata).toMatchObject({
        pluginId: 'row-wiki',
        plugin: 'WIKI',
        access: 'read',
      });
      const failure = await failureOf(execute(turn.tools, 'wiki__connect', {}));
      expect(failure.outcome).toBe('needs_auth');
      expect(t.callTool).not.toHaveBeenCalled();
      // Nobody asks an app without a login for its tools.
      expect(t.refreshTools).not.toHaveBeenCalled();
    });

    it('is offered when it is the only app and was never connected', async () => {
      const t = setup([pkg('wiki', ['look'])], [row('wiki', [], 0, lost)]);
      const turn = await t.service.forTurn('u', 'c');
      expect(turn).toMatchObject({ names: [], lost: ['WIKI'] });
    });

    it('counts towards the 64 tools, as blocked ones do', async () => {
      const names = Array.from({ length: TURN_TOOLS_MAX }, (_, i) => `t${i}`);
      const blocked = ruled('read', 't0', 'block');
      const packages = [pkg('docs', names), pkg('wiki', ['look'])];
      const fits = setup(packages, [row('docs', names, 0, blocked)]);
      expect(
        Object.keys((await fits.service.forTurn('u', 'c'))!.tools),
      ).toHaveLength(64);
      const over = setup(packages, [
        row('docs', names, 0, blocked),
        row('wiki', [], 0, lost),
      ]);
      await expect(over.service.forTurn('u', 'c')).rejects.toMatchObject({
        response: { code: 'PLUGIN_TOO_MANY_TOOLS' },
      });
    });

    it.each([true, false])(
      'ends a login that the app refuses, sent: %s',
      async (sent) => {
        vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const wiki: PluginPackage = {
          ...pkg('wiki', ['look'], 'write'),
          auth: 'oauth',
        };
        const t = setup(
          [wiki],
          [row('wiki', ['look'], 0, ruled('write', 'look', 'auto'))],
        );
        t.token.mockResolvedValueOnce('t1').mockResolvedValueOnce('t2');
        t.callTool.mockImplementation(async (target) => {
          await target.token!();
          await target.token!('t1');
          throw new PluginCallError('NEEDS_AUTH', 'log in', sent);
        });
        t.refused.mockRejectedValue(new Error('SECRET of the database'));
        const { tools } = (await t.service.forTurn('u', 'c'))!;
        const failure = await failureOf(execute(tools, 'wiki__look', {}));
        // The app answered 401: it did nothing, so this is not `unknown`.
        expect(failure.outcome).toBe('needs_auth');
        expect(t.token.mock.calls).toEqual([[undefined], ['t1']]);
        expect(t.refused.mock.calls).toEqual([
          ['row-wiki', packageSource(wiki), 't2'],
        ]);
      },
    );
  });

  describe('a call that failed', () => {
    beforeEach(() => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    it.each<
      [
        ToolAccess,
        ConstructorParameters<typeof PluginCallError>[0],
        boolean,
        string | undefined,
      ]
    >([
      ['write', 'TIMEOUT', true, 'unknown'],
      ['delete', 'UNREACHABLE', true, 'unknown'],
      ['write', 'UNREADABLE', true, 'unknown'],
      ['write', 'TIMEOUT', false, undefined],
      ['write', 'APP_ERROR', true, undefined],
      ['read', 'TIMEOUT', true, undefined],
      ['read', 'UNREADABLE', true, undefined],
    ])('%s, %s, sent %s: %s', async (access, code, sent, outcome) => {
      const t = setup(
        [pkg('wiki', ['look'], access)],
        [row('wiki', ['look'], 0, ruled(access, 'look', 'auto'))],
      );
      t.callTool.mockRejectedValue(new PluginCallError(code, 'why', sent));
      const turn = (await t.service.forTurn('u', 'c'))!;
      for (const work of [
        execute(turn.tools, 'wiki__look', {}),
        turn.run('row-wiki', 'wiki__look', {}, new AbortController().signal),
      ]) {
        const failure = await failureOf(work);
        expect(failure.outcome).toBe(outcome);
        expect(failure.message).toMatch(/^why/);
        expect(failure.message.includes('not known')).toBe(!!outcome);
      }
      expect(t.callTool).toHaveBeenCalledTimes(2);
    });
  });

  describe('once the outcome of a call is not known', () => {
    const { signal } = new AbortController();
    beforeEach(() => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    const turnWith = async (outcomeUnknown?: boolean) => {
      const wiki = pkg('wiki', ['save', 'wipe', 'look']);
      wiki.tools[0]!.access = 'write';
      wiki.tools[1]!.access = 'delete';
      const toolRules = [
        ...ruled('write', 'save', 'auto').toolRules!,
        ...ruled('delete', 'wipe', 'auto').toolRules!,
      ];
      const t = setup(
        [wiki],
        [row('wiki', ['save', 'wipe', 'look'], 0, { toolRules })],
      );
      t.callTool.mockResolvedValue('done');
      const turn = (await t.service.forTurn('u', 'c', undefined, {
        outcomeUnknown,
      }))!;
      return { ...t, turn };
    };
    const lost = () => new PluginCallError('TIMEOUT', 'too slow', true);
    /** Only what the user approves, and reads. */
    const expectNoneUnasked = async ({
      turn,
      callTool,
    }: Awaited<ReturnType<typeof turnWith>>) => {
      callTool.mockClear();
      for (const name of ['wiki__save', 'wiki__wipe']) {
        const failure = await failureOf(execute(turn.tools, name, {}));
        expect(failure.outcome).toBeUndefined();
        expect(failure.message).toContain('nothing was done');
      }
      expect(callTool).not.toHaveBeenCalled();
      expect(await execute(turn.tools, 'wiki__look', {})).toBe('done');
      expect(await turn.run('row-wiki', 'wiki__save', {}, signal)).toBe('done');
    };

    it('writes nothing more unasked after one that ran on its own', async () => {
      const t = await turnWith();
      t.callTool.mockRejectedValueOnce(lost());
      await failureOf(execute(t.turn.tools, 'wiki__save', {}));
      await expectNoneUnasked(t);
    });

    it('nor after one the user approved', async () => {
      const t = await turnWith();
      t.callTool.mockRejectedValueOnce(lost());
      await failureOf(t.turn.run('row-wiki', 'wiki__save', {}, signal));
      await expectNoneUnasked(t);
    });

    it('nor when that was so before the turn', async () => {
      await expectNoneUnasked(await turnWith(true));
    });

    it('goes on after a failure that is known, and after that of a read', async () => {
      const t = await turnWith();
      t.callTool
        .mockRejectedValueOnce(new PluginCallError('APP_ERROR', 'no', true))
        .mockRejectedValueOnce(lost());
      await failureOf(execute(t.turn.tools, 'wiki__save', {}));
      await failureOf(execute(t.turn.tools, 'wiki__look', {}));
      expect(await execute(t.turn.tools, 'wiki__save', {})).toBe('done');
    });
  });

  describe('a call that was stopped, or failed in a way nobody knows', () => {
    beforeEach(() => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    const outcomeOf = async (
      access: ToolAccess,
      how: 'stop' | 'odd error',
      sent: boolean,
      through: 'execute' | 'run',
    ) => {
      const t = setup(
        [pkg('wiki', ['look'], access)],
        [row('wiki', ['look'], 0, ruled(access, 'look', 'auto'))],
      );
      const abort = new AbortController();
      const error = new Error('SECRET');
      t.callTool.mockImplementation(async (_t, _n, _a, _s, onSent) => {
        if (sent) onSent!();
        if (how === 'stop') abort.abort(error);
        throw error;
      });
      const turn = (await t.service.forTurn('u', 'c'))!;
      const work =
        through === 'execute'
          ? execute(turn.tools, 'wiki__look', {}, abort.signal)
          : turn.run('row-wiki', 'wiki__look', {}, abort.signal);
      return { work, error };
    };

    it.each(
      (['write', 'delete'] as const).flatMap((access) =>
        (['stop', 'odd error'] as const).flatMap((how) =>
          (['execute', 'run'] as const).flatMap((through) =>
            [true, false].map((sent) => ({ access, how, through, sent })),
          ),
        ),
      ),
    )(
      '$access, $how, $through: unknown only when sent ($sent)',
      async ({ access, how, through, sent }) => {
        const { work } = await outcomeOf(access, how, sent, through);
        const failure = await failureOf(work);
        expect(failure.outcome).toBe(sent ? 'unknown' : undefined);
        expect(failure.message).not.toContain('SECRET');
      },
    );

    it('stays for a read what it was', async () => {
      const stopped = await outcomeOf('read', 'stop', true, 'execute');
      await expect(stopped.work).rejects.toBe(stopped.error);
      const odd = await outcomeOf('read', 'odd error', true, 'execute');
      expect(await failureOf(odd.work)).toMatchObject({
        message: 'the tool could not be run',
        outcome: undefined,
      });
    });
  });

  describe('a tool that ran on its own when the turn began', () => {
    beforeEach(() => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    it.each<[ToolAccess, string, ReturnType<typeof row>[], string?]>([
      [
        'write',
        'changed',
        [row('wiki', ['look'], 0, ruled('write', 'look', 'auto', 'other'))],
      ],
      [
        'write',
        'asks',
        [row('wiki', ['look'], 0, ruled('write', 'look', 'ask'))],
      ],
      [
        'read',
        'asks',
        [row('wiki', ['look'], 0, ruled('read', 'look', 'ask'))],
      ],
      [
        'write',
        'is blocked',
        [row('wiki', ['look'], 0, ruled('write', 'look', 'block'))],
        'blocked',
      ],
      [
        'read',
        'is lost',
        [row('wiki', ['look'], 0, { status: 'needs_auth' })],
        'needs_auth',
      ],
      ['write', 'is off, disabled or removed', []],
      ['read', 'is off, disabled or removed', []],
    ])('%s: does not run when it %s by now', async (access, how, now, out) => {
      const t = setup(
        [pkg('wiki', ['look'], access)],
        [row('wiki', ['look'], 0, ruled(access, 'look', 'auto'))],
      );
      const { tools } = (await t.service.forTurn('u', 'c'))!;
      t.findMany.mockResolvedValue(now);
      const failure = await failureOf(execute(tools, 'wiki__look', {}));
      expect(failure.outcome).toBe(out);
      expect(failure.message).toContain('nothing was done');
      expect(failure.message.includes('approval')).toBe(
        how === 'changed' || how === 'asks',
      );
      expect(t.callTool).not.toHaveBeenCalled();
    });

    it('does not run, and shows nothing, when the rights cannot be read', async () => {
      const t = setup([pkg('wiki', ['look'])], [row('wiki', ['look'])]);
      const turn = (await t.service.forTurn('u', 'c'))!;
      t.findMany.mockRejectedValue(new Error('SECRET of the database'));
      const { signal } = new AbortController();
      for (const work of [
        execute(turn.tools, 'wiki__look', {}),
        turn.run('row-wiki', 'wiki__look', {}, signal),
      ]) {
        expect((await failureOf(work)).message).not.toContain('SECRET');
      }
      expect(t.callTool).not.toHaveBeenCalled();
    });
  });

  describe('running an approved call', () => {
    const { signal } = new AbortController();
    const asking = async () => {
      const t = setup(
        [pkg('wiki', ['look', 'a.b'], 'write')],
        [row('wiki', ['look', 'a.b'])],
      );
      t.callTool.mockResolvedValue('done');
      return { ...t, turn: (await t.service.forTurn('u', 'c'))! };
    };

    it('runs a tool that asks, under its own name', async () => {
      const t = await asking();
      const name = modelToolName('wiki', 'a.b');
      expect(t.turn.tools[name]!.execute).toBeUndefined();
      expect(await t.turn.run('row-wiki', name, { q: 'a' }, signal)).toBe(
        'done',
      );
      expect(t.callTool).toHaveBeenCalledExactlyOnceWith(
        { url: 'https://wiki.example/mcp' },
        'a.b',
        { q: 'a' },
        signal,
        expect.any(Function),
      );
    });

    it.each<[string, ReturnType<typeof row>[], string | undefined]>([
      [
        'blocked',
        [row('wiki', ['look'], 0, ruled('write', 'look', 'block'))],
        'blocked',
      ],
      [
        'lost',
        [row('wiki', ['look'], 0, { status: 'needs_auth' })],
        'needs_auth',
      ],
      ['off, disabled or removed', [], undefined],
      ['without the tool', [row('wiki', ['a.b'])], undefined],
      // Maybe with another account; whether that is logged in does not matter.
      [
        'installed again',
        [{ ...row('wiki', ['look']), id: 'row-new' }],
        undefined,
      ],
      [
        'installed again without a login',
        [
          {
            ...row('wiki', ['look'], 0, { status: 'needs_auth' }),
            id: 'row-new',
          },
        ],
        undefined,
      ],
    ])('refuses when the app is by now %s', async (_what, rows, outcome) => {
      const t = await asking();
      t.findMany.mockResolvedValue(rows);
      const failure = await failureOf(
        t.turn.run('row-wiki', 'wiki__look', {}, signal),
      );
      expect(failure.outcome).toBe(outcome);
      expect(t.callTool).not.toHaveBeenCalled();
    });

    it('refuses a name nobody has', async () => {
      const t = await asking();
      await failureOf(t.turn.run('row-wiki', 'wiki__nope', {}, signal));
      expect(t.callTool).not.toHaveBeenCalled();
    });
  });
});
