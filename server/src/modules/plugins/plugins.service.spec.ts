import { Logger } from '@nestjs/common';
import type { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { PluginCallError } from './mcp-client.service.js';
import type { McpClientService } from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';
import type { PackagesService } from './packages.service.js';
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
};

/** A definition whose schema is `chars` characters long as JSON. */
const sized = (name: string, chars: number, description = '') => {
  const inputSchema = { type: 'object' as const, title: '' };
  inputSchema.title = 'x'.repeat(chars - JSON.stringify(inputSchema).length);
  return { name, description, inputSchema };
};

function setup() {
  const listTools = vi.fn<McpClientService['listTools']>();
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const service = new PluginsService(
    { userPlugin: { updateMany } } as unknown as PrismaService,
    {} as PackagesService,
    { listTools } as unknown as McpClientService,
  );
  const warn = vi
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  /** Asks for a refresh and lets it end. */
  const refresh = async (id = 'row') => {
    service.refreshTools(id, pkg);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { listTools, updateMany, warn, refresh };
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
    t.listTools.mockResolvedValue([sized('a', 100)]);
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(3);
    expect(t.updateMany).toHaveBeenCalledTimes(1);
    // A success leaves no wait behind.
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(4);
  });

  it('also waits after an error nobody expected', async () => {
    const t = setup();
    t.listTools.mockResolvedValue([sized('a', 100)]);
    t.updateMany.mockRejectedValue(new Error('SECRET'));
    await t.refresh();
    await t.refresh();
    expect(t.listTools).toHaveBeenCalledTimes(1);
    expect(t.warn.mock.calls).toEqual([['Refresh of wiki failed: UNKNOWN']]);
  });

  it('cuts a description at 8 000 characters', async () => {
    const t = setup();
    t.listTools.mockResolvedValue([sized('a', 100, 'd'.repeat(8_001))]);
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
    t.listTools.mockResolvedValue(tools);
    await t.refresh();
    expect(t.updateMany).toHaveBeenCalledTimes(stored ? 1 : 0);
    expect(t.warn.mock.calls).toEqual(
      stored ? [] : [['Refresh of wiki failed: TOOLS_TOO_LARGE']],
    );
  });
});
