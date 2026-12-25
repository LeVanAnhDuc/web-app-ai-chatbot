import { packageSource, sourceOf } from './app-source.js';
import type { StoredSource } from './app-source.js';
import type { PluginPackage } from './package-loader.js';
import type { PackagesService } from './packages.service.js';

const wiki: PluginPackage = {
  id: 'wiki',
  name: 'Wiki',
  description: 'short',
  about: 'long',
  url: 'https://wiki.example/mcp',
  auth: 'oauth',
  authOrigins: ['https://login.example'],
  tools: [{ name: 'look', label: 'Xem', access: 'read' }],
  skills: [{ name: 'sum', description: 'd', instructions: 'SUM' }],
};
const packages = {
  find: (id: string) => (id === wiki.id ? wiki : null),
} as unknown as PackagesService;

const row = (over: Partial<StoredSource> = {}): StoredSource => ({
  id: '1a2b3c4d-0000-4000-8000-000000000000',
  catalogId: null,
  name: 'Của tôi',
  url: 'https://mine.example/mcp',
  status: 'ready',
  tools: [
    { name: 'look', description: 'x', inputSchema: {}, readOnly: true },
    { name: 'save', description: 'y', inputSchema: {} },
  ],
  credential: null,
  ...over,
});

describe('sourceOf', () => {
  it('gives the package, whatever the row says', () => {
    const source = sourceOf(
      row({ catalogId: 'wiki', name: 'old', url: null }),
      packages,
    );
    expect(source).toEqual({
      catalogId: 'wiki',
      prefix: 'wiki',
      logName: 'wiki',
      name: 'Wiki',
      description: 'short',
      about: 'long',
      url: 'https://wiki.example/mcp',
      auth: 'oauth',
      authOrigins: ['https://login.example'],
      tools: wiki.tools,
      skills: wiki.skills,
    });
    expect(source).toEqual(packageSource(wiki));
  });

  it('gives nothing when the package is gone', () => {
    expect(sourceOf(row({ catalogId: 'gone' }), packages)).toBeNull();
  });

  it('builds a custom app from its row, every tool a write', () => {
    expect(sourceOf(row(), packages)).toEqual({
      catalogId: null,
      prefix: 'x1a2b3c4d',
      logName: 'custom',
      name: 'Của tôi',
      description: '',
      about: '',
      url: 'https://mine.example/mcp',
      auth: 'none',
      authOrigins: null,
      tools: [
        {
          name: 'look',
          label: 'look',
          access: 'write',
          declaredReadOnly: true,
        },
        { name: 'save', label: 'save', access: 'write' },
      ],
      skills: [],
    });
  });

  it.each([
    ['waits for a login', { status: 'needs_auth' as const }],
    ['has one', { credential: {} }],
  ])('has a custom app log in when it %s', (_what, over) => {
    expect(sourceOf(row(over), packages)!.auth).toBe('oauth');
  });

  it('takes a row whose tools were not read', () => {
    const { tools: _tools, ...rest } = row();
    expect(sourceOf(rest, packages)!.tools).toEqual([]);
  });
});
