import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { ToolSet } from 'ai';
import { TURN_TOOLS_MAX } from '@ai-chatbot/shared';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { PluginCallError } from './mcp-client.service.js';
import type { McpClientService } from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';
import type { PackagesService } from './packages.service.js';
import { modelToolName, PluginToolsService } from './plugin-tools.service.js';
import type { PluginAuthService } from './plugin-auth.service.js';
import type { PluginsService } from './plugins.service.js';

const HOUR = 60 * 60 * 1000;

const pkg = (id: string, tools: string[]): PluginPackage => ({
  id,
  name: id.toUpperCase(),
  description: '',
  about: '',
  url: `https://${id}.example/mcp`,
  auth: 'none',
  authOrigins: [],
  tools: tools.map((name) => ({ name, label: `Nhãn ${name}`, access: 'read' })),
});
const definition = (name: string) => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
});
const row = (catalogId: string, tools: string[], ageMs = 0) => ({
  id: `row-${catalogId}`,
  catalogId,
  tools: tools.map(definition),
  toolsAt: new Date(Date.now() - ageMs),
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
      target: (_id: string, { url }: PluginPackage) => ({ url }),
    } as unknown as PluginAuthService,
  );
  return { service, findMany, findFirst, callTool, refreshTools };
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
    expect(t.refreshTools.mock.calls).toEqual([['row-wiki', wiki]]);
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
});
