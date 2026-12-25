import { Logger } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { PluginCallError } from './mcp-client.service.js';
import type { McpClientService, ToolDefinition } from './mcp-client.service.js';
import { packageSource } from './app-source.js';
import type { AppSource } from './app-source.js';
import type { PluginPackage } from './package-loader.js';
import type { PackagesService } from './packages.service.js';
import type { PluginAuthService } from './plugin-auth.service.js';
import { PluginsService } from './plugins.service.js';

const MINUTE = 60_000;
const pkg: PluginPackage = {
  id: 'wiki',
  name: 'Wiki',
  description: '',
  about: '',
  url: 'https://wiki.example/mcp',
  auth: 'none',
  authOrigins: [],
  tools: ['a', 'b', 'c', 'd'].map((name) => ({
    name,
    label: name,
    access: 'read',
  })),
  skills: [{ name: 'sum', description: 'd', instructions: 'SUM' }],
};

/** A definition whose schema is `chars` characters long as JSON. */
const sized = (name: string, chars: number, description = '') => {
  const inputSchema = { type: 'object' as const, title: '' };
  inputSchema.title = 'x'.repeat(chars - JSON.stringify(inputSchema).length);
  return { name, description, inputSchema };
};

const listed = (tools: ToolDefinition[]) => ({ tools, isCut: false });

function setup() {
  const listTools = vi.fn<McpClientService['listTools']>();
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const findFirst = vi.fn();
  const find = vi.fn((id: string) => (id === pkg.id ? pkg : null));
  const service = new PluginsService(
    { userPlugin: { updateMany, findFirst } } as unknown as PrismaService,
    { find } as unknown as PackagesService,
    { listTools } as unknown as McpClientService,
    {
      target: (_id: string, { url }: AppSource) => ({ url }),
    } as unknown as PluginAuthService,
  );
  const warn = vi
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  /** Asks for a refresh and lets it end. */
  const refresh = async (id = 'row') => {
    service.refreshTools(id, packageSource(pkg));
    await vi.advanceTimersByTimeAsync(0);
  };
  return { service, listTools, updateMany, findFirst, warn, refresh };
}

describe('PluginsService.refreshTools', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits 10 minutes after a failure, for that app only', async () => {
    const t = setup();
    t.listTools.mockRejectedValue(new PluginCallError('UNREACHABLE', 'x'));
    await t.refresh();
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(1);
    await t.refresh('other');
    expect(t.listTools).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    t.listTools.mockResolvedValue(listed([sized('a', 100)]));
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(3);
    expect(t.updateMany).toHaveBeenCalledTimes(1);
    // A success leaves no wait behind.
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(4);
  });

  it('also waits after an error nobody expected', async () => {
    const t = setup();
    t.listTools.mockResolvedValue(listed([sized('a', 100)]));
    t.updateMany.mockRejectedValue(new Error('SECRET'));
    await t.refresh();
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(1);
    expect(t.warn.mock.calls).toEqual([['Refresh of wiki failed: UNKNOWN']]);
  });

  it('cuts a description at 8 000 characters', async () => {
    const t = setup();
    t.listTools.mockResolvedValue(listed([sized('a', 100, 'd'.repeat(8_001))]));
    await t.refresh();
    const { data } = t.updateMany.mock.calls[0]![0] as {
      data: { tools: { description: string }[] };
    };
    expect(data.tools[0]!.description).toBe('d'.repeat(8_000));
  });

  it.each([
    ['a schema of 16 000', [sized('a', 16_000)], true],
    ['a schema of 16 001', [sized('a', 16_001)], false],
    [
      'more than 60 000 together',
      ['a', 'b', 'c', 'd'].map((name) => sized(name, 15_000)),
      false,
    ],
    [
      'a huge tool that is not of the package',
      [sized('a', 100), sized('other', 100_000)],
      true,
    ],
  ])('judges the size of %s', async (_what, tools, stored) => {
    const t = setup();
    t.listTools.mockResolvedValue(listed(tools));
    await t.refresh();
    expect(t.updateMany).toHaveBeenCalledTimes(stored ? 1 : 0);
    expect(t.warn.mock.calls).toEqual(
      stored ? [] : [['Refresh of wiki failed: TOOLS_TOO_LARGE']],
    );
  });
});

describe('PluginsService.read', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** The row as the database would hold it, updates included. */
  const withRow = (over: object = {}) => {
    const t = setup();
    const row = {
      id: 'row',
      catalogId: 'wiki',
      name: 'Wiki',
      enabled: true,
      status: 'ready',
      createdAt: new Date(0),
      tools: [sized('a', 100)] as unknown,
      toolRules: [],
      toolsAt: new Date(Date.now() - 10 * MINUTE),
      ...over,
    };
    t.findFirst.mockImplementation(async () => ({ ...row }));
    t.updateMany.mockImplementation(async ({ data }: { data: object }) => {
      Object.assign(row, data);
      return { count: 1 };
    });
    /** Opens the page and lets a refresh it started end. */
    const open = async () => {
      const detail = await t.service.read('user', 'row');
      await vi.advanceTimersByTimeAsync(0);
      return detail!.tools.map((tool) => tool.name);
    };
    return { ...t, open };
  };

  it('answers at once and refreshes behind it', async () => {
    const t = withRow();
    let answer!: (tools: ReturnType<typeof sized>[]) => void;
    t.listTools.mockReturnValue(
      new Promise((r) => (answer = (tools) => r(listed(tools)))),
    );
    expect(await t.open()).toEqual(['a']);
    // Still running: not asked twice.
    expect(await t.open()).toEqual(['a']);
    expect(t.listTools).toHaveBeenCalledTimes(1);
    answer([sized('a', 100), sized('b', 100)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(await t.open()).toEqual(['a', 'b']);
  });

  it('refreshes once in 10 minutes after a success', async () => {
    const t = withRow();
    t.listTools.mockResolvedValue(listed([sized('a', 100)]));
    await t.open();
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    await t.open();
    expect(t.listTools).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await t.open();
    expect(t.listTools).toHaveBeenCalledTimes(2);
  });

  it('does not fail with the app, and leaves it alone for 10 minutes', async () => {
    const t = withRow();
    t.listTools.mockRejectedValue(new PluginCallError('UNREACHABLE', 'SECRET'));
    expect(await t.open()).toEqual(['a']);
    expect(await t.open()).toEqual(['a']);
    expect(t.listTools).toHaveBeenCalledTimes(1);
    expect(t.warn.mock.calls).toEqual([
      ['Refresh of wiki failed: UNREACHABLE'],
    ]);
  });

  it('asks nobody for an app of someone else or without a package', async () => {
    const gone = withRow({ catalogId: 'gone' });
    expect(await gone.open()).toEqual([]);
    expect(gone.listTools).not.toHaveBeenCalled();
    const t = setup();
    t.findFirst.mockResolvedValue(null);
    expect(await t.service.read('user', 'row')).toBeNull();
    expect(t.findFirst).toHaveBeenCalledWith({
      where: { id: 'row', userId: 'user' },
      include: {
        credential: { select: { connectedAt: true } },
        toolRules: true,
      },
    });
    expect(t.listTools).not.toHaveBeenCalled();
  });
});

describe('PluginsService.skillFor', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the instructions under the full id, of an app that is on', async () => {
    const t = setup();
    t.findFirst.mockResolvedValue({ id: 'row' });

    await expect(t.service.skillFor('u', 'wiki:sum')).resolves.toEqual({
      name: 'wiki:sum',
      instructions: 'SUM',
    });
    expect(t.findFirst).toHaveBeenCalledWith({
      where: { userId: 'u', catalogId: 'wiki', enabled: true },
      select: { id: true },
    });
  });

  it('gives nothing without such an app', async () => {
    const t = setup();
    t.findFirst.mockResolvedValue(null);

    await expect(t.service.skillFor('u', 'wiki:sum')).resolves.toBeNull();
  });

  it.each(['wiki:other', 'gone:sum'])(
    'gives nothing for %s, without looking for an app',
    async (id) => {
      const t = setup();

      await expect(t.service.skillFor('u', id)).resolves.toBeNull();
      expect(t.findFirst).not.toHaveBeenCalled();
    },
  );
});
