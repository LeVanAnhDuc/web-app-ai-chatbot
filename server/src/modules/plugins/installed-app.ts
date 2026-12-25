import { PLUGINS_MAX } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { cut } from '../../common/text/storable.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PluginCallError } from './mcp-client.service.js';
import type {
  McpClientService,
  McpTarget,
  ToolDefinition,
} from './mcp-client.service.js';
import type { PluginPackage } from './package-loader.js';

/** Why an app gave no tools. */
export type FetchFailure =
  PluginCallError['code'] | 'NO_TOOLS' | 'TOOLS_TOO_LARGE';

/**
 * Definitions go to the model with every call of every turn, outside the context
 * budget. Characters; schemas and the total are measured as JSON.
 */
const DESCRIPTION_MAX = 8_000;
const SCHEMA_MAX = 16_000;
const DEFINITIONS_MAX = 60_000;

/** The tools of the package that the app really has; at least one. */
export async function fetchTools(
  mcp: McpClientService,
  pkg: PluginPackage,
  target: McpTarget,
): Promise<ToolDefinition[] | FetchFailure> {
  let offered: ToolDefinition[];
  try {
    offered = await mcp.listTools(target);
  } catch (error) {
    if (!(error instanceof PluginCallError)) throw error;
    return error.code;
  }
  const tools = pkg.tools.flatMap(({ name }) => {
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
 * The row of a package in an account: a new one, or the one a parallel install
 * made first. Without tools the app still needs its login.
 */
export async function claimApp(
  tx: Prisma.TransactionClient,
  userId: string,
  pkg: PluginPackage,
  tools?: ToolDefinition[],
): Promise<{ id: string; created: boolean }> {
  // Serialises this user's installs, so neither the limit nor the package
  // can be taken twice. NO KEY: a new chat of the user is not blocked.
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  const where = { userId, catalogId: pkg.id };
  const raced = await tx.userPlugin.findFirst({ where, select: { id: true } });
  if (raced) return { id: raced.id, created: false };
  if ((await tx.userPlugin.count({ where: { userId } })) >= PLUGINS_MAX) {
    throw new ApiException(409, { code: 'LIMIT_REACHED' });
  }
  const row = await tx.userPlugin.create({
    data: {
      ...where,
      name: pkg.name,
      status: tools ? 'ready' : 'needs_auth',
      tools: (tools ?? []) as unknown as Prisma.InputJsonValue,
      toolsAt: new Date(),
    },
    select: { id: true },
  });
  return { id: row.id, created: true };
}
