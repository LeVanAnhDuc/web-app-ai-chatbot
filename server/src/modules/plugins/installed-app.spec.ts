import { customSource, packageSource } from './app-source.js';
import { fetchTools } from './installed-app.js';
import type { McpClientService, ToolDefinition } from './mcp-client.service.js';

const definition = (name: string): ToolDefinition => ({
  name,
  description: `does ${name}`,
  inputSchema: { type: 'object' },
});
const many = (count: number) =>
  Array.from({ length: count }, (_, i) => definition(`t${i}`));

const url = 'https://app.example/mcp';
const custom = customSource({ id: 'a', name: 'A', url });
const wiki = packageSource({
  id: 'wiki',
  name: 'Wiki',
  description: '',
  about: '',
  url,
  auth: 'none',
  authOrigins: [],
  skills: [],
  tools: [{ name: 't50', label: 'T', access: 'read' }],
});

const fetched = (
  source: typeof custom,
  offered: ToolDefinition[],
  isCut = false,
) =>
  fetchTools(
    {
      listTools: async () => ({ tools: offered, isCut }),
    } as unknown as McpClientService,
    source,
    { url },
  );

describe('fetchTools of a custom app', () => {
  it('takes every tool, 40 at most', async () => {
    expect(await fetched(custom, many(40))).toEqual(many(40));
    expect(await fetched(custom, many(41))).toBe('TOOLS_LIMIT');
  });

  it('leaves the limit out of a package, which lists its own', async () => {
    expect(await fetched(wiki, many(60))).toEqual([definition('t50')]);
  });

  it('counts a list that was cut as too many, for a custom app only', async () => {
    expect(await fetched(custom, many(3), true)).toBe('TOOLS_LIMIT');
    expect(await fetched(wiki, many(60), true)).toEqual([definition('t50')]);
  });

  it('skips the names no route can hold', async () => {
    const dots = ['.', '..', '...'].map(definition);
    expect(await fetched(custom, dots)).toEqual([definition('...')]);
  });

  it('skips names that are not 1 to 128 visible ASCII characters', async () => {
    const kept = ['a', '~!/.%"<b>', 'x'.repeat(128)].map(definition);
    const skipped = [
      '',
      'a b',
      'tìm',
      'a\u200bb',
      'a\u202eb',
      'a\n',
      '\u007f',
      'x'.repeat(129),
    ].map(definition);
    expect(await fetched(custom, [...skipped, ...kept])).toEqual(kept);
    expect(await fetched(custom, skipped)).toBe('NO_TOOLS');
    // Those it skips do not count.
    expect(await fetched(custom, [...skipped, ...many(40)])).toHaveLength(40);
  });

  it('keeps the first of two tools with one name', async () => {
    const second = { ...definition('a'), description: 'another' };
    expect(await fetched(custom, [definition('a'), second])).toEqual([
      definition('a'),
    ]);
  });
});
