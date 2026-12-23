import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from './system-prompt.js';
import type { SystemPromptInput } from './system-prompt.js';

const FULL: SystemPromptInput = {
  accountInstructions: 'ACCOUNT-TEXT',
  project: {
    instructions: 'PROJECT-TEXT',
    documents: [
      { name: 'de-cuong.md', content: 'DOC-ONE' },
      { name: 'ghi "chú"', content: 'DOC-TWO' },
    ],
  },
  skill: { name: 'dich', instructions: 'SKILL-TEXT' },
};

/** The marker of each part, in the order the parts must appear. */
const PARTS = [
  'ACCOUNT-TEXT',
  'PROJECT-TEXT',
  'DOC-ONE',
  'DOC-TWO',
  'SKILL-TEXT',
];

describe('buildSystemPrompt', () => {
  it.each<SystemPromptInput>([
    {},
    { accountInstructions: '' },
    { accountInstructions: ' \n\t' },
    { project: { instructions: ' ', documents: [] } },
    { skill: { name: 'dich', instructions: ' \n' } },
    {
      accountInstructions: '',
      project: { instructions: '', documents: [{ name: 'a', content: '' }] },
    },
  ])('is undefined when every part is empty: %j', (input) => {
    expect(buildSystemPrompt(input)).toBeUndefined();
  });

  it('puts the four parts in the order of spec §5', () => {
    const prompt = buildSystemPrompt(FULL)!;
    const positions = PARTS.map((p) => prompt.indexOf(p));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual(positions.toSorted((a, b) => a - b));
    expect(prompt).toContain('de-cuong.md');
    expect(prompt).toContain('/dich');
  });

  it('says that project instructions win and that documents are reference material', () => {
    const prompt = buildSystemPrompt({ project: FULL.project })!;
    expect(prompt).toMatch(/conflict.*account instructions/i);
    expect(prompt).toMatch(/reference material/i);
  });

  // Every subset of the four parts: exactly the chosen ones, no stray heading.
  it('leaves no heading for an absent part, whatever the combination', () => {
    const TAGS = [
      '<account_instructions>',
      '<project_instructions>',
      '<project_documents>',
      '<skill_instructions>',
    ];
    for (let mask = 1; mask < 16; mask++) {
      const has = (bit: number) => (mask & (1 << bit)) !== 0;
      const prompt = buildSystemPrompt({
        accountInstructions: has(0) ? 'a' : '',
        project: {
          instructions: has(1) ? 'p' : '',
          documents: has(2) ? [{ name: 'd', content: 'c' }] : [],
        },
        skill: has(3) ? { name: 's', instructions: 'k' } : undefined,
      })!;
      expect(TAGS.map((tag) => prompt.includes(tag))).toEqual(
        TAGS.map((_, bit) => has(bit)),
      );
      expect(prompt).not.toMatch(/\n{3,}|^\s|\s$/);
    }
  });
});
