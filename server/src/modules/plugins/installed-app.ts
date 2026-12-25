import { CUSTOM_TOOLS_MAX, PLUGINS_MAX } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { cut } from '../../common/text/storable.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AppSource } from './app-source.js';
import { PluginCallError } from './mcp-client.service.js';
import type {
  McpClientService,
  McpTarget,
  ToolDefinition,
} from './mcp-client.service.js';

/** Why an app gave no tools. */
export type FetchFailure =
  PluginCallError['code'] | 'NO_TOOLS' | 'TOOLS_LIMIT' | 'TOOLS_TOO_LARGE';

/**
 * Definitions go to the model with every call of every turn, outside the context
 * budget. Characters; schemas and the total are measured as JSON.
 */
const DESCRIPTION_MAX = 8_000;
const SCHEMA_MAX = 16_000;
const DEFINITIONS_MAX = 60_000;

/**
 * A name the user can read and tell from another: he is asked about it. `.` and `..`
 * are no part of a path, so the route that sets the rule of a tool cannot name them.
 */
const isUsable = (name: string) =>
  /^[\x21-\x7e]{1,128}$/.test(name) && name !== '.' && name !== '..';

/**
 * The tools an app may offer, at least one: those its package lists and it really
 * has, or all of a custom app.
 */
export async function fetchTools(
  mcp: McpClientService,
  source: AppSource,
  target: McpTarget,
): Promise<ToolDefinition[] | FetchFailure> {
  let offered: ToolDefinition[];
  let isCut: boolean;
  try {
    ({ tools: offered, isCut } = await mcp.listTools(target));
  } catch (error) {
    if (!(error instanceof PluginCallError)) throw error;
    return error.code;
  }
  let names = source.tools.map((t) => t.name);
  if (source.catalogId === null) {
    names = [...new Set(offered.map((t) => t.name).filter(isUsable))];
    // Before anything is looked up: a stranger may send any number of them.
    if (isCut || names.length > CUSTOM_TOOLS_MAX) return 'TOOLS_LIMIT';
  }
  const tools = names.flatMap((name) => {
    const tool = offered.find((t) => t.name === name);
    return tool
      ? { ...tool, description: cut(tool.description, DESCRIPTION_MAX) }
      : [];
  });
  if (tools.length === 0) return 'NO_TOOLS';
  const sizeOf = (value: unknown) => JSON.stringify(value).length;
  return tools.some((tool) => sizeOf(tool.inputSchema) > SCHEMA_MAX) ||
    sizeOf(tools) > DEFINITIONS_MAX
    ? 'TOOLS_TOO_LARGE'
    : tools;
}

/**
 * Taken first by everything that changes a login, so a new one and the end of the
 * old one do not mix. False when the app is gone.
 */
export async function lockApp(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<
    unknown[]
  >`SELECT id FROM "UserPlugin" WHERE id = ${id}::uuid FOR UPDATE`;
  return rows.length > 0;
}

/**
 * The row of an app in an account: a new one, or the one a parallel install made
 * first. Without tools the app still needs its login.
 */
export async function claimApp(
  tx: Prisma.TransactionClient,
  userId: string,
  { catalogId, url, name }: AppSource,
  tools?: ToolDefinition[],
): Promise<{ id: string; created: boolean }> {
  // Serialises this user's installs, so neither the limit nor the app
  // can be taken twice. NO KEY: a new chat of the user is not blocked.
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  const where = catalogId === null ? { userId, url } : { userId, catalogId };
  const raced = await tx.userPlugin.findFirst({ where, select: { id: true } });
  if (raced) return { id: raced.id, created: false };
  if ((await tx.userPlugin.count({ where: { userId } })) >= PLUGINS_MAX) {
    throw new ApiException(409, { code: 'LIMIT_REACHED' });
  }
  const row = await tx.userPlugin.create({
    data: {
      ...where,
      name,
      status: tools ? 'ready' : 'needs_auth',
      tools: (tools ?? []) as unknown as Prisma.InputJsonValue,
      toolsAt: new Date(),
    },
    select: { id: true },
  });
  return { id: row.id, created: true };
}
