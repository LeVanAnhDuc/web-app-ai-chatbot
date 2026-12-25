/** Apps one account may have installed. */
export const PLUGINS_MAX = 20;
/** Tools of all apps together that one turn may offer to the model. */
export const TURN_TOOLS_MAX = 64;

/** What happens when the model calls the tool: it runs, the user is asked, or it does not run. */
export type ToolRule = 'auto' | 'ask' | 'block';

export interface PluginToolInfo {
  name: string;
  label: string;
  access: 'read' | 'write' | 'delete';
}

/** One package of the marketplace, as seen by one user. */
export interface CatalogPlugin {
  id: string;
  name: string;
  description: string;
  about: string;
  host: string;
  auth: 'none' | 'oauth';
  tools: PluginToolInfo[];
  /** The id of the user's installed app, null when not installed. */
  installedId: string | null;
}

export interface InstalledPlugin {
  id: string;
  catalogId: string | null;
  name: string;
  description: string;
  host: string;
  enabled: boolean;
  status: 'ready' | 'needs_auth';
  /** False when the package is gone: the app can only be removed. */
  supported: boolean;
  auth: 'none' | 'oauth';
  /** ISO 8601; null when nobody is logged in to the app. */
  connectedAt: string | null;
  createdAt: string;
}

export interface InstalledPluginDetail extends InstalledPlugin {
  about: string;
  /** `rule` is null while the definition of the tool has not been read. */
  tools: (PluginToolInfo & { rule: ToolRule | null })[];
}

export interface InstallResult {
  plugin: InstalledPlugin;
  /** Where the browser goes to log in to the app. */
  authorizationUrl?: string;
}

export interface AuthCallbackResult {
  pluginId: string;
  result: 'connected' | 'denied' | 'failed';
}
