import type { ToolDefinition } from './mcp-client.service.js';
import type { ToolAccess } from './package-loader.js';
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
    expect(fingerprintOf('read', tool)).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintOf('read', reordered)).toBe(fingerprintOf('read', tool));
  });

  it('does not hold what the app claims about reading', () => {
    expect(fingerprintOf('write', { ...tool, readOnly: true })).toBe(
      fingerprintOf('write', tool),
    );
  });

  it('changes with the description, the schema, the order of a list and the access', () => {
    const all = [
      ...[tool, otherWords, otherSchema, otherOrder].map((t) =>
        fingerprintOf('read', t),
      ),
      fingerprintOf('write', tool),
      fingerprintOf('delete', tool),
    ];
    expect(new Set(all).size).toBe(6);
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
    const auto = (access: ToolAccess) => ({
      rule: 'auto' as const,
      fingerprint: fingerprintOf(access, tool),
    });
    expect(ruleFor('write', tool, auto('write'))).toBe('auto');
    expect(ruleFor('write', reordered, auto('write'))).toBe('auto');
    expect(ruleFor('write', otherWords, auto('write'))).toBe('ask');
    expect(ruleFor('delete', otherSchema, auto('delete'))).toBe('ask');
    expect(ruleFor('read', otherWords, auto('read'))).toBe('ask');
    // The package calls it a write by now: that was never allowed.
    expect(ruleFor('write', tool, auto('read'))).toBe('ask');
  });

  it.each(['ask', 'block'] as const)('keeps %s through a change', (rule) => {
    const stored = { rule, fingerprint: fingerprintOf('read', tool) };
    for (const access of ['read', 'write', 'delete'] as const) {
      expect(ruleFor(access, tool, stored)).toBe(rule);
      expect(ruleFor(access, otherWords, stored)).toBe(rule);
    }
  });
});
