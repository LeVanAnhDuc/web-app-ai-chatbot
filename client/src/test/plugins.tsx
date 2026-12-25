import type {
  AuthCallbackResult,
  CatalogPlugin,
  InstalledPlugin,
  InstalledPluginDetail,
  PluginToolInfo,
  ToolRule,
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
  skills: [],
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
  skills: [],
  ...over,
});

export const LOGIN_URL = 'https://auth.notion.example/authorize?state=s1';

/** An app that needs a login. */
export const notionPackage = () =>
  packageOf({
    id: 'notion',
    name: 'Notion',
    description: 'Tìm, đọc và viết trang.',
    host: 'mcp.notion.com',
    auth: 'oauth',
  });
export const notionInstalled = (over: Partial<InstalledPlugin> = {}) =>
  installedOf({
    id: 'i-notion',
    catalogId: 'notion',
    name: 'Notion',
    host: 'mcp.notion.com',
    auth: 'oauth',
    connectedAt: '2026-12-25T04:00:00.000Z',
    ...over,
  });
export const notionLost = () => notionInstalled({ status: 'needs_auth', connectedAt: null });

/** An app the user added by its address, which no answer of the server repeats. */
export const CUSTOM_URL = 'https://mcp.kho-example.com/mcp?key=k1';
export const CUSTOM_LOGIN_URL = 'https://login.kho-example.com:8443/authorize?state=s2';
export const customInstalled = (over: Partial<InstalledPlugin> = {}) =>
  installedOf({
    id: 'i-custom',
    catalogId: null,
    name: 'Kho nội bộ',
    description: '',
    host: 'mcp.kho-example.com',
    ...over,
  });
export const customLost = () => customInstalled({ status: 'needs_auth', auth: 'oauth' });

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
    tools: TOOLS,
    /** By tool name; null while the definitions have not been read. */
    rules: null as Record<string, ToolRule> | null,
    /** Where a login starts; undefined when the app turns out to be connected. */
    authorizationUrl: LOGIN_URL as string | undefined,
    callback: { pluginId: 'i-notion', result: 'connected' } as AuthCallbackResult,
    onWrite: async (): Promise<void> => undefined,
  };
  const notFound = () => new ApiError(404, { code: 'NOT_FOUND' });

  async function fetch(path: string, init?: RequestInit): Promise<unknown> {
    const id = path.split('/')[2];
    if (init?.method) await store.onWrite();
    if (path === '/plugins/oauth/callback') return store.callback;
    if (init?.method === 'POST' && path.endsWith('/connect')) {
      const lost = store.installed.find((p) => p.id === id);
      if (!lost) throw notFound();
      return { plugin: lost, authorizationUrl: store.authorizationUrl };
    }
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { catalogId: string } | { name: string };
      if ('name' in body) {
        const { authorizationUrl } = store;
        const plugin = {
          ...(authorizationUrl ? customLost() : customInstalled()),
          name: body.name,
        };
        store.installed = [...store.installed, plugin];
        return { plugin, authorizationUrl };
      }
      const { catalogId } = body;
      const { name, description, host, auth, skills } = store.packages.find(
        (p) => p.id === catalogId,
      )!;
      const authorizationUrl = auth === 'oauth' ? store.authorizationUrl : undefined;
      const status = authorizationUrl ? 'needs_auth' : 'ready';
      const plugin = installedOf({
        id: `i-${catalogId}`,
        catalogId,
        name,
        description,
        host,
        auth,
        status,
        skills,
      });
      store.installed = [plugin, ...store.installed]; // by name, as the server does
      return { plugin, authorizationUrl };
    }
    if (path === '/plugins/catalog') {
      const idOf = (p: CatalogPlugin) => store.installed.find((i) => i.catalogId === p.id)?.id;
      return { plugins: store.packages.map((p) => ({ ...p, installedId: idOf(p) ?? null })) };
    }
    if (path === '/plugins') return { plugins: store.installed };
    const plugin = store.installed.find((p) => p.id === id);
    if (!plugin) throw notFound();
    if (init?.method === 'PUT') {
      const name = decodeURIComponent(path.split('/')[4]);
      const { rule } = JSON.parse(String(init.body)) as { rule: ToolRule };
      store.rules = { ...store.rules, [name]: rule };
      return { tool: { ...store.tools.find((tool) => tool.name === name)!, rule } };
    }
    if (init?.method === 'DELETE' && path.endsWith('/connection')) {
      const lost = { ...plugin, status: 'needs_auth' as const, connectedAt: null };
      store.installed = store.installed.map((p) => (p.id === id ? lost : p));
      return undefined;
    }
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
      about: plugin.supported && plugin.catalogId ? 'AI đọc mục lục của một repo.' : '',
      tools: plugin.supported
        ? store.tools.map((tool) => ({ ...tool, rule: store.rules?.[tool.name] ?? null }))
        : [],
    };
    return { plugin: detail };
  }
  return { store, fetch };
}
