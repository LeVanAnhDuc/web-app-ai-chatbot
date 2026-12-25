import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLUGIN_SKILL_ID } from '@ai-chatbot/shared';
import {
  loadPackages,
  MARKETPLACE_DIR,
  parsePackage,
} from './package-loader.js';

const valid = {
  id: 'demo',
  name: 'Demo',
  description: 'A demo package.',
  about: 'What it does and where the data goes.',
  url: 'https://mcp.example.com/mcp',
  auth: 'none',
  authOrigins: [],
  tools: [{ name: 'search', label: 'Tìm kiếm', access: 'read' }],
};
const [tool] = valid.tools;

describe('parsePackage', () => {
  it('returns a valid package', () => {
    expect(parsePackage('demo', valid)).toEqual(valid);
  });

  it('accepts a login at the origins it names', () => {
    const pkg = {
      ...valid,
      auth: 'oauth',
      authOrigins: ['https://login.example.com'],
    };

    expect(parsePackage('demo', pkg)).toEqual(pkg);
  });

  it('accepts a name of 60 characters', () => {
    const name = 'a'.repeat(60);

    expect(parsePackage('demo', { ...valid, name }).name).toBe(name);
  });

  it.each([
    ['an id that differs from the folder', { id: 'other' }, 'id'],
    ['an id with capitals', { id: 'Demo' }, 'id'],
    ['an id that starts with a digit', { id: '7wiki' }, 'id'],
    ['an id that starts with a hyphen', { id: '-wiki' }, 'id'],
    ['an id longer than 20', { id: 'a'.repeat(21) }, 'id'],
    ['a name longer than 60', { name: 'a'.repeat(61) }, 'name'],
    ['an http url', { url: 'http://mcp.example.com/mcp' }, 'url'],
    ['an unknown auth', { auth: 'basic' }, 'auth'],
    ['oauth without an origin to log in at', { auth: 'oauth' }, 'authOrigins'],
    [
      'an http origin',
      { auth: 'oauth', authOrigins: ['http://login.example.com'] },
      'authOrigins',
    ],
    ['no tools', { tools: [] }, 'tools'],
    ['a duplicate tool name', { tools: [tool, tool] }, 'tools'],
    [
      'an unknown access',
      { tools: [{ ...tool, access: 'admin' }] },
      'tools.0.access',
    ],
    ['an unknown key', { icon: 'x.png' }, 'icon'],
    ['an unknown tool key', { tools: [{ ...tool, extra: true }] }, 'extra'],
  ])('refuses %s, naming folder and field', (_, change, field) => {
    const folder = 'id' in change && change.id !== 'other' ? change.id : 'demo';

    expect(() => parsePackage(folder, { ...valid, ...change })).toThrow(
      new RegExp(`${folder}.*${field.replaceAll('.', '\\.')}`, 's'),
    );
  });
});

it.each(['read', 'write', 'delete'] as const)('accepts a %s tool', (access) => {
  const [tool] = valid.tools;
  const pkg = parsePackage('demo', { ...valid, tools: [{ ...tool, access }] });
  expect(pkg.tools[0]!.access).toBe(access);
});

describe('loadPackages', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'marketplace-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function add(folder: string, content: string): void {
    mkdirSync(join(dir, folder));
    writeFileSync(join(dir, folder, 'plugin.json'), content);
  }

  it('sorts packages by name', () => {
    add('aaa', JSON.stringify({ ...valid, id: 'aaa', name: 'Zulu' }));
    add('bbb', JSON.stringify({ ...valid, id: 'bbb', name: 'Alpha' }));

    expect(loadPackages(dir).map((p) => p.id)).toEqual(['bbb', 'aaa']);
  });

  it('names the folder of a file that is not JSON', () => {
    add('broken', '{');

    expect(() => loadPackages(dir)).toThrow(/broken/);
  });

  describe('the skills of a package', () => {
    const file =
      '---\ndescription: Tóm tắt một trang\n---\n\nĐọc rồi tóm tắt.\n';

    function addSkill(name: string, content: string): void {
      mkdirSync(join(dir, 'demo', 'skills'), { recursive: true });
      writeFileSync(join(dir, 'demo', 'skills', name), content);
    }
    const skills = () => loadPackages(dir)[0]!.skills;

    beforeEach(() => add('demo', JSON.stringify(valid)));

    it('are none without a skills folder', () => {
      expect(skills()).toEqual([]);
    });

    it('come from skills/*.md, by name', () => {
      addSkill('tom-tat.md', file);
      addSkill('a'.repeat(32) + '.md', file);

      expect(skills()).toEqual(
        ['a'.repeat(32), 'tom-tat'].map((name) => ({
          name,
          description: 'Tóm tắt một trang',
          instructions: 'Đọc rồi tóm tắt.',
        })),
      );
    });

    it('read the same with CRLF line ends', () => {
      addSkill('tom-tat.md', '---\ndescription: d\n---\none\ntwo\n');
      addSkill(
        'tom-tat-2.md',
        '---\r\ndescription: d\r\n---\r\none\r\ntwo\r\n',
      );

      expect(skills().map((s) => [s.description, s.instructions])).toEqual([
        ['d', 'one\ntwo'],
        ['d', 'one\ntwo'],
      ]);
    });

    it('take a description of 120 and instructions of 4 000 characters', () => {
      // Counted as Postgres does: the emoji is one.
      const description = '🙂'.repeat(120);
      const instructions = 'x'.repeat(4000);
      addSkill(
        'tom-tat.md',
        `---\ndescription: ${description}\n---\n${instructions}`,
      );

      expect(skills()).toEqual([
        { name: 'tom-tat', description, instructions },
      ]);
    });

    const front = (lines: string, body = 'Body') =>
      `---\n${lines}\n---\n${body}`;

    it.each([
      ['no frontmatter', 'tom-tat.md', 'Body'],
      ['frontmatter that never ends', 'tom-tat.md', '---\ndescription: d\n'],
      ['an unknown key', 'tom-tat.md', front('description: d\nicon: x')],
      ['no description', 'tom-tat.md', front('')],
      [
        'two descriptions',
        'tom-tat.md',
        front('description: a\ndescription: b'),
      ],
      ['an empty description', 'tom-tat.md', front('description:  ')],
      ['an empty body', 'tom-tat.md', front('description: d', ' \n\n')],
      [
        'a description of 121 characters',
        'tom-tat.md',
        front(`description: ${'d'.repeat(121)}`),
      ],
      [
        'a body of 4 001 characters',
        'tom-tat.md',
        front('description: d', 'x'.repeat(4001)),
      ],
      ['a name with capitals', 'TomTat.md', front('description: d')],
      ['a name of 33', `${'a'.repeat(33)}.md`, front('description: d')],
      ['another extension', 'tom-tat.txt', front('description: d')],
    ])('refuses %s, naming package and file', (_, name, content) => {
      addSkill(name, content);

      expect(() => loadPackages(dir)).toThrow(new RegExp(`demo.*${name}`, 's'));
    });
  });

  it('loads the packages of this repo', () => {
    const packages = loadPackages(MARKETPLACE_DIR);

    expect(
      packages.map((p) => [p.id, p.url, p.tools.map((t) => t.name)]),
    ).toEqual([
      [
        'context7',
        'https://mcp.context7.com/mcp',
        ['resolve-library-id', 'query-docs'],
      ],
      [
        'deepwiki',
        'https://mcp.deepwiki.com/mcp',
        ['read_wiki_structure', 'ask_wiki_question'],
      ],
      [
        'linear',
        'https://mcp.linear.app/mcp',
        [
          'list_issues',
          'get_issue',
          'list_comments',
          'list_projects',
          'list_teams',
          'list_issue_statuses',
          'list_users',
          'save_issue',
          'save_comment',
        ],
      ],
      [
        'notion',
        'https://mcp.notion.com/mcp',
        [
          'notion-search',
          'notion-fetch',
          'notion-get-comments',
          'notion-create-pages',
          'notion-update-page',
          'notion-move-pages',
          'notion-create-comment',
          'notion-delete-pages',
        ],
      ],
    ]);
  });

  it('loads the skills of the packages of this repo', () => {
    const skills = loadPackages(MARKETPLACE_DIR).flatMap((p) =>
      p.skills.map((s) => ({ ...s, id: `${p.id}:${s.name}`, tools: p.tools })),
    );

    expect(skills.map((s) => s.id)).toEqual([
      'context7:tra-tai-lieu',
      'deepwiki:hoi-repo',
      'linear:tao-cong-viec',
      'linear:tom-tat-cong-viec',
      'notion:tim-tai-lieu',
      'notion:tom-tat',
    ]);
    for (const { id, instructions, tools } of skills) {
      expect(id).toMatch(PLUGIN_SKILL_ID);
      // Tools are named by what they do: the model knows them by other names.
      for (const { name } of tools) expect(instructions).not.toContain(name);
    }
  });

  // A write listed as a read would run without a question (ADR-0017).
  it('asks before whatever the apps with a login can change', () => {
    const rights = loadPackages(MARKETPLACE_DIR)
      .filter((p) => p.auth === 'oauth')
      .map((p) => ({
        id: p.id,
        authOrigins: p.authOrigins,
        write: p.tools.filter((t) => t.access === 'write').map((t) => t.name),
        delete: p.tools.filter((t) => t.access === 'delete').map((t) => t.name),
      }));

    expect(rights).toEqual([
      {
        id: 'linear',
        authOrigins: ['https://mcp.linear.app'],
        write: ['save_issue', 'save_comment'],
        delete: [],
      },
      {
        id: 'notion',
        authOrigins: ['https://mcp.notion.com'],
        write: [
          'notion-create-pages',
          'notion-update-page',
          'notion-move-pages',
          'notion-create-comment',
        ],
        delete: ['notion-delete-pages'],
      },
    ]);
  });
});
