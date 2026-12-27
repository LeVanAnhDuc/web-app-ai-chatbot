import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';
import { madeDocuments } from './madeDocuments';

const step = (pluginId: string, output: unknown, state = 'output-available') => ({
  type: 'dynamic-tool',
  toolName: 'x',
  toolCallId: String(Math.random()),
  toolMetadata: { pluginId, plugin: 'p', label: 'l' },
  input: {},
  state,
  output,
});
const made = (fileId: string, version: number, losses?: string[]) => ({
  fileId,
  name: `${fileId}.docx`,
  format: 'docx',
  version,
  ...(losses && { losses }),
});
const read = (...parts: unknown[]) => [
  ...madeDocuments({ id: 'm', role: 'assistant', parts } as unknown as ChatMessage).values(),
];

describe('madeDocuments', () => {
  it('shows a file once, at its last version, with all that was lost', () => {
    expect(
      read(
        step('office', made('a', 2, ['comment'])),
        step('office', made('b', 1)),
        step('office', made('a', 3, ['tracked', 'comment'])),
      ),
    ).toMatchObject([
      { fileId: 'a', version: 3, losses: ['comment', 'tracked'] },
      { fileId: 'b', version: 1 },
    ]);
  });

  it('takes nothing from other apps or from steps without a file', () => {
    expect(
      read(
        step('notes', made('a', 2)),
        step('office', 'text'),
        step('office', undefined, 'output-error'),
        { type: 'text', text: 'x' },
      ),
    ).toEqual([]);
  });
});
