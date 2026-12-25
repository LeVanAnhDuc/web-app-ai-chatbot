import { createHash } from 'node:crypto';
import type { ToolRule } from '@ai-chatbot/shared';
import type { ToolDefinition } from './mcp-client.service.js';
import type { ToolAccess } from './package-loader.js';

/** The order of the keys says nothing, and jsonb does not keep it. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, inner]) => [key, sorted(inner)]),
  );
}

/**
 * Changes with what the tool says it does, what it takes, and whether the package
 * calls it a read or a write.
 */
export function fingerprintOf(
  access: ToolAccess,
  tool: ToolDefinition,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([access, tool.description, sorted(tool.inputSchema)]),
    )
    .digest('hex');
}

/**
 * What happens when the model calls the tool. `auto` was given to the tool as it
 * was then: one that has changed since is asked about again.
 */
export function ruleFor(
  access: ToolAccess,
  tool: ToolDefinition,
  stored?: { rule: ToolRule; fingerprint: string },
): ToolRule {
  if (!stored) return access === 'read' ? 'auto' : 'ask';
  return stored.rule === 'auto' &&
    stored.fingerprint !== fingerprintOf(access, tool)
    ? 'ask'
    : stored.rule;
}
