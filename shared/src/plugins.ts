/** Apps one account may have installed. */
export const PLUGINS_MAX = 20;
/** Tools an app added by its address may have. */
export const CUSTOM_TOOLS_MAX = 40;
/** The name the user gives such an app, in code points after `cleanText`. */
export const CUSTOM_NAME_MAX = 60;
/** Tools of all apps together that one turn may offer to the model. */
export const TURN_TOOLS_MAX = 64;

/** A skill of a package: the package id, `:`, the skill's name. An own skill has no `:`. */
export const PLUGIN_SKILL_ID = /^[a-z][a-z0-9-]{0,19}:[a-z0-9-]{1,32}$/;

export interface PluginSkillInfo {
  /** `notion:tom-tat`: what `skillId` and the stored `skillName` hold. */
  id: string;
  description: string;
}

/** What happens when the model calls the tool: it runs, the user is asked, or it does not run. */
export type ToolRule = 'auto' | 'ask' | 'block';

export interface PluginToolInfo {
  name: string;
  label: string;
  access: 'read' | 'write' | 'delete';
  /** An app added by its address claims this only reads. Shown as a claim, never a right. */
  declaredReadOnly?: true;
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
  skills: PluginSkillInfo[];
  /** The id of the user's installed app, null when not installed. */
  installedId: string | null;
}

export interface InstalledPlugin {
  id: string;
  /** Null for an app the user added by its address. */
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
  /** Those of its package; empty when the package is gone. */
  skills: PluginSkillInfo[];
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
  /** Of `failed`, when another login would end the same way. */
  reason?: 'TOOLS_LIMIT';
}
