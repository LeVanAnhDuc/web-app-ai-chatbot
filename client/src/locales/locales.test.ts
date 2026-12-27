import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it } from 'vitest';
import en from './en';
import packages from './en/packages.json';
import vi from './vi';

function texts(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]];
  return Object.entries(node as object).flatMap(([key, value]) =>
    texts(value, path ? `${path}.${key}` : key),
  );
}

/** Names of the values and tags of a message, however deep. */
function names(message: string): string[] {
  const found = new Set<string>();
  const walk = (nodes: unknown[]) => {
    for (const node of nodes as { type: number; value: string; children?: unknown[] }[]) {
      if (node.type !== 0 && node.type !== 7) found.add(node.value);
      if (node.children) walk(node.children);
      const { options } = node as { options?: Record<string, { value: unknown[] }> };
      for (const option of Object.values(options ?? {})) walk(option.value);
    }
  };
  walk(new IntlMessageFormat(message, 'en').getAst());
  return [...found].sort();
}

describe('the two languages', () => {
  const english = new Map(texts(en));

  it('have the same texts with the same values in them', () => {
    expect([...english.keys()].sort()).toEqual(
      texts(vi)
        .map(([key]) => key)
        .sort(),
    );
    for (const [key, text] of texts(vi)) {
      expect([key, names(english.get(key)!)]).toEqual([key, names(text)]);
    }
  });

  it('leave no Vietnamese in English', () => {
    const left = [...english].filter(([, text]) => /[À-ỹđĐ]/.test(text));
    expect(left).toEqual([]);
  });

  it('cover everything the built-in apps say', () => {
    const root = join(__dirname, '../../../server/marketplace');
    const said = readdirSync(root).flatMap((id) => {
      const app = JSON.parse(readFileSync(join(root, id, 'plugin.json'), 'utf8'));
      const skills = readdirSync(join(root, id, 'skills')).map(
        (file) =>
          /^description: (.*)$/m.exec(readFileSync(join(root, id, 'skills', file), 'utf8'))![1]!,
      );
      return [
        app.description,
        app.about,
        ...app.tools.map((tool: { label: string }) => tool.label),
        ...skills.map((text) => text.trim()),
      ];
    });
    expect(said.filter((text) => !(text in packages))).toEqual([]);
  });
});
