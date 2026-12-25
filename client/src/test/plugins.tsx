import type {
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
  PluginToolInfo,
} from '@ai-chatbot/shared';
import { ApiError } from '@/libs/api';

const TOOLS: PluginToolInfo[] = [
  { name: 'resolve', label: 'Tìm thư viện', access: 'read' },
  { name: 'docs', label: 'Tra tài liệu', access: 'read' },
];

export const packageOf = (over: Partial<CatalogPlugin> = {}): CatalogPlugin => ({
  id: 'context7',
  name: 'Context7',
  description: 'Tra tài liệu mới nhất của các thư viện lập trình.',
  about: 'AI tìm thư viện bạn đang hỏi.',
  host: 'mcp.context7.com',
  auth: 'none',
  tools: TOOLS,
  installedId: null,
  ...over,
});

export const installedOf = (over: Partial<InstalledPlugin> = {}): InstalledPlugin => ({
  id: 'i-deepwiki',
  catalogId: 'deepwiki',
  name: 'DeepWiki',
  description: 'Hỏi đáp về mã nguồn của một repo GitHub công khai.',
  host: 'mcp.deepwiki.com',
  enabled: true,
  status: 'ready',
  supported: true,
  auth: 'none',
  connectedAt: null,
  createdAt: '2026-12-25T04:00:00.000Z',
  ...over,
});

/**
 * The plugin routes over a small store: Context7 is not installed, DeepWiki is. `onWrite`
 * runs before a write is stored; throw or wait in it.
 */
export function fakePlugins() {
  const store = {
    packages: [
      packageOf(),
      packageOf({
        id: 'deepwiki',
        name: 'DeepWiki',
        description: 'Hỏi đáp về mã nguồn của một repo GitHub công khai.',
        host: 'mcp.deepwiki.com',
      }),
    ],
    installed: [installedOf()],
    onWrite: async (): Promise<void> => undefined,
  };
  const notFound = () => new ApiError(404, { code: 'NOT_FOUND' });

  async function fetch(path: string, init?: RequestInit): Promise<unknown> {
    const id = path.split('/')[2];
    if (init?.method) await store.onWrite();
    if (init?.method === 'POST') {
      const { catalogId } = JSON.parse(String(init.body)) as { catalogId: string };
      const { name, description, host } = store.packages.find((p) => p.id === catalogId)!;
      const plugin = installedOf({ id: `i-${catalogId}`, catalogId, name, description, host });
      store.installed = [plugin, ...store.installed]; // by name, as the server does
      return { plugin };
    }
    if (path === '/plugins/catalog') {
      const idOf = (p: CatalogPlugin) => store.installed.find((i) => i.catalogId === p.id)?.id;
      return { plugins: store.packages.map((p) => ({ ...p, installedId: idOf(p) ?? null })) };
    }
    if (path === '/plugins') return { plugins: store.installed };
    const plugin = store.installed.find((p) => p.id === id);
    if (!plugin) throw notFound();
    if (init?.method === 'DELETE') {
      store.installed = store.installed.filter((p) => p.id !== id);
      return undefined;
    }
    if (init?.method === 'PATCH') {
      const next = { ...plugin, ...(JSON.parse(String(init.body)) as { enabled: boolean }) };
      store.installed = store.installed.map((p) => (p.id === id ? next : p));
      return { plugin: next };
    }
    const detail: InstalledPluginDetail = {
      ...plugin,
      about: plugin.supported ? 'AI đọc mục lục của một repo.' : '',
      tools: plugin.supported ? TOOLS.map((tool) => ({ ...tool, rule: null })) : [],
    };
    return { plugin: detail };
  }
  return { store, fetch };
}
