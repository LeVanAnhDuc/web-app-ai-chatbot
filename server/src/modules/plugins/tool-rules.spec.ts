import type { ToolDefinition } from './mcp-client.service.js';
import { fingerprintOf, ruleFor } from './tool-rules.js';

const tool: ToolDefinition = {
  name: 'save',
  description: 'saves a page',
  inputSchema: {
    type: 'object',
    properties: {
      page: { type: 'string', description: 'its name' },
      tags: { type: 'array', items: { type: 'string', maxLength: 9 } },
    },
    required: ['page', 'tags'],
  },
};
const reordered: ToolDefinition = {
  inputSchema: {
    required: ['page', 'tags'],
    properties: {
      tags: { items: { maxLength: 9, type: 'string' }, type: 'array' },
      page: { description: 'its name', type: 'string' },
    },
    type: 'object',
  },
  description: 'saves a page',
  name: 'save',
};
const otherWords = { ...tool, description: 'deletes a page' };
const otherSchema: ToolDefinition = {
  ...tool,
  inputSchema: { ...tool.inputSchema, required: ['page'] },
};
const otherOrder: ToolDefinition = {
  ...tool,
  inputSchema: { ...tool.inputSchema, required: ['tags', 'page'] },
};

describe('fingerprintOf', () => {
  it('ignores the order of keys, at every level', () => {
    expect(fingerprintOf(tool)).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintOf(reordered)).toBe(fingerprintOf(tool));
  });

  it('changes with the description, the schema and the order of a list', () => {
    const all = [tool, otherWords, otherSchema, otherOrder].map(fingerprintOf);
    expect(new Set(all).size).toBe(4);
  });
});

describe('ruleFor', () => {
  it.each([
    ['read', 'auto'],
    ['write', 'ask'],
    ['delete', 'ask'],
  ] as const)('lets a tool that can %s: %s', (access, rule) => {
    expect(ruleFor(access, tool)).toBe(rule);
  });

  it('keeps auto only while the tool is what it was', () => {
    const stored = { rule: 'auto' as const, fingerprint: fingerprintOf(tool) };
    expect(ruleFor('write', tool, stored)).toBe('auto');
    expect(ruleFor('write', reordered, stored)).toBe('auto');
    expect(ruleFor('write', otherWords, stored)).toBe('ask');
    expect(ruleFor('delete', otherSchema, stored)).toBe('ask');
    expect(ruleFor('read', otherWords, stored)).toBe('ask');
  });

  it.each(['ask', 'block'] as const)('keeps %s through a change', (rule) => {
    const stored = { rule, fingerprint: fingerprintOf(tool) };
    for (const access of ['read', 'write', 'delete'] as const) {
      expect(ruleFor(access, tool, stored)).toBe(rule);
      expect(ruleFor(access, otherWords, stored)).toBe(rule);
    }
  });
});
