import type { PluginToolInfo } from '@ai-chatbot/shared';
import type { ToolDefinition } from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';
import type { PackagesService } from './packages.service.js';

/**
 * All the module knows about an app, from its package or, for one the user added by
 * its address (a custom app), from its row.
 */
export interface AppSource {
  /** Null for a custom app. */
  catalogId: string | null;
  /** Prefix of its tool names for the model. */
  prefix: string;
  /** What logs may call it: the package id, or 'custom'. */
  logName: string;
  name: string;
  description: string;
  about: string;
  url: string;
  auth: 'none' | 'oauth';
  /** Null for a custom app: found out and pinned when a login begins. */
  authOrigins: string[] | null;
  tools: PluginToolInfo[];
  skills: PluginPackage['skills'];
}

/** What of a stored app says what it is; `tools` only when it was read. */
export interface StoredSource {
  id: string;
  catalogId: string | null;
  name: string;
  url: string | null;
  status: 'ready' | 'needs_auth';
  tools?: unknown;
  credential: object | null;
}

/** Null when the package of the app is gone. */
export function sourceOf(
  row: StoredSource,
  packages: PackagesService,
): AppSource | null {
  if (row.catalogId !== null) {
    const pkg = packages.find(row.catalogId);
    return pkg && packageSource(pkg);
  }
  if (row.url === null) return null;
  return customSource({
    id: row.id,
    name: row.name,
    url: row.url,
    tools: row.tools as ToolDefinition[] | undefined,
    auth: row.status === 'needs_auth' || row.credential ? 'oauth' : 'none',
  });
}

export function packageSource({ id, ...pkg }: PluginPackage): AppSource {
  return { ...pkg, catalogId: id, prefix: id, logName: id };
}

/**
 * What the app says about its tools is only shown: each of them counts as one that
 * writes, so it asks until the user decides otherwise.
 */
export function customSource(app: {
  /** Missing before it is installed: nothing is offered to a model then. */
  id?: string;
  name: string;
  url: string;
  tools?: ToolDefinition[];
  auth?: AppSource['auth'];
}): AppSource {
  return {
    catalogId: null,
    prefix: `x${(app.id ?? '').slice(0, 8)}`,
    logName: 'custom',
    name: app.name,
    description: '',
    about: '',
    url: app.url,
    auth: app.auth ?? 'none',
    authOrigins: null,
    tools: (app.tools ?? []).map(({ name, readOnly }) => ({
      name,
      label: name,
      access: 'write',
      ...(readOnly ? { declaredReadOnly: true } : {}),
    })),
    skills: [],
  };
}

/** An app in a log line; a custom one is known only by its id, once it has one. */
export function logNameOf(
  { catalogId, logName }: AppSource,
  id: string | undefined,
): string {
  return catalogId === null && id !== undefined ? `${logName} ${id}` : logName;
}
