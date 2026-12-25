import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanText,
  codePointLength,
  SKILL_DESCRIPTION_MAX,
  SKILL_INSTRUCTIONS_MAX,
  SKILL_NAME,
} from '@ai-chatbot/shared';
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
  skills: PluginSkill[];
}

/** One file `skills/<name>.md` of a package. */
export interface PluginSkill {
  name: string;
  description: string;
  instructions: string;
}

/** `server/marketplace`, the same number of levels up from `src/` and `dist/` (ADR-0017). */
export const MARKETPLACE_DIR = fileURLToPath(
  new URL('../../../marketplace/', import.meta.url),
);

const text = z.string().min(1);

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
        access: z.enum(['read', 'write', 'delete']),
      }),
    )
    .min(1)
    .refine(
      (tools) => new Set(tools.map((tool) => tool.name)).size === tools.length,
      'tool names must be unique',
    ),
});

/** What `plugin.json` says; the skills are files of their own. */
export function parsePackage(
  folder: string,
  raw: unknown,
): Omit<PluginPackage, 'skills'> {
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

const FRONTMATTER = /^---\n(.*?)\n---(?:\n|$)(.*)$/s;
const DESCRIPTION = 'description:';

function parseSkill(
  folder: string,
  file: string,
  content: string,
): PluginSkill {
  const refuse = (problem: string) =>
    new Error(`Invalid package "${folder}": skills/${file}: ${problem}`);
  const name = file.slice(0, -extname(file).length);
  if (extname(file) !== '.md' || !SKILL_NAME.test(name)) {
    throw refuse(`the file must be <name>.md, the name ${SKILL_NAME.source}`);
  }
  const parts = FRONTMATTER.exec(content.replaceAll('\r\n', '\n'));
  if (!parts) throw refuse('no frontmatter');
  const [, head, body] = parts as unknown as [string, string, string];
  const [line, ...others] = head.split('\n').filter((l) => l.trim() !== '');
  if (!line?.startsWith(DESCRIPTION) || others.length > 0) {
    throw refuse('the frontmatter takes one line, `description: ...`');
  }
  const checked = (what: string, raw: string, max: number) => {
    const text = cleanText(raw);
    const length = codePointLength(text);
    if (length === 0 || length > max) {
      throw refuse(`${what} must have 1 to ${max} characters`);
    }
    return text;
  };
  return {
    name,
    description: checked(
      'the description',
      line.slice(DESCRIPTION.length),
      SKILL_DESCRIPTION_MAX,
    ),
    instructions: checked('the body', body, SKILL_INSTRUCTIONS_MAX),
  };
}

/** By name; none when the package has no `skills` folder. */
function loadSkills(dir: string, folder: string): PluginSkill[] {
  const skills = join(dir, folder, 'skills');
  if (!existsSync(skills)) return [];
  return readdirSync(skills)
    .sort()
    .map((file) =>
      parseSkill(folder, file, readFileSync(join(skills, file), 'utf8')),
    );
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
      return {
        ...parsePackage(entry.name, raw),
        skills: loadSkills(dir, entry.name),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
