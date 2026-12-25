import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export type ToolAccess = 'read' | 'write' | 'delete';

export interface PluginPackage {
  id: string;
  name: string;
  description: string;
  about: string;
  url: string;
  auth: 'none' | 'oauth';
  authOrigins: string[];
  tools: { name: string; label: string; access: ToolAccess }[];
}

/** `server/marketplace`, the same number of levels up from `src/` and `dist/` (ADR-0017). */
export const MARKETPLACE_DIR = fileURLToPath(
  new URL('../../../marketplace/', import.meta.url),
);

const text = z.string().min(1);

// Non-read tools are part of the format but have nothing to run them yet, so a
// package that has them is refused instead of half working.
const schema = z.strictObject({
  // Tool names start with it, and some providers want a letter there.
  id: z.string().regex(/^[a-z][a-z0-9-]{0,19}$/),
  // The width of UserPlugin.name.
  name: text.max(60),
  description: text,
  about: text,
  url: z.url({ protocol: /^https$/ }),
  auth: z.enum(['none', 'oauth']),
  authOrigins: z.array(z.url({ protocol: /^https$/ })),
  tools: z
    .array(
      z.strictObject({
        name: text,
        label: text,
        access: z
          .enum(['read', 'write', 'delete'])
          .refine((access) => access === 'read', 'only read is supported yet'),
      }),
    )
    .min(1)
    .refine(
      (tools) => new Set(tools.map((tool) => tool.name)).size === tools.length,
      'tool names must be unique',
    ),
});

export function parsePackage(folder: string, raw: unknown): PluginPackage {
  const result = schema
    .refine((pkg) => pkg.id === folder, {
      path: ['id'],
      message: 'must equal the folder name',
    })
    .refine((pkg) => pkg.auth === 'none' || pkg.authOrigins.length > 0, {
      path: ['authOrigins'],
      message: 'oauth needs at least one',
    })
    .safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid package "${folder}": ${problems}`);
  }
  return result.data;
}

export function loadPackages(dir: string): PluginPackage[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      let raw: unknown;
      try {
        raw = JSON.parse(
          readFileSync(join(dir, entry.name, 'plugin.json'), 'utf8'),
        );
      } catch (cause) {
        throw new Error(`Invalid package "${entry.name}": plugin.json`, {
          cause,
        });
      }
      return parsePackage(entry.name, raw);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
