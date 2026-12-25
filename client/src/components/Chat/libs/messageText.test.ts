import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';
import { answerBlocks, messageText } from './messageText';

const TOOL = {
  type: 'dynamic-tool',
  toolName: 'x',
  toolCallId: 'c1',
  state: 'output-available',
  input: { q: 'bí mật' },
  output: 'kết quả',
} as const;
const answer = (parts: ChatMessage['parts']): ChatMessage => ({
  id: 'm',
  role: 'assistant',
  parts,
});

describe('messageText', () => {
  it('takes only the text, with a blank line where a step was', () => {
    const m = answer([
      { type: 'step-start' },
      { type: 'text', text: 'Để mình xem.' },
      TOOL,
      { type: 'step-start' },
      { type: 'text', text: 'Xong' },
      { type: 'text', text: ' rồi.' },
    ]);
    expect(messageText(m)).toBe('Để mình xem.\n\nXong rồi.');
  });
});

describe('answerBlocks', () => {
  it('keeps the order, joins neighbouring text and leaves out empty text', () => {
    const m = answer([
      { type: 'step-start' },
      { type: 'text', text: 'Một ' },
      { type: 'text', text: 'hai' },
      TOOL,
      { type: 'step-start' },
      { type: 'text', text: '' },
      { ...TOOL, toolCallId: 'c2' },
      { type: 'step-start' },
      { type: 'text', text: 'ba' },
    ]);
    expect(answerBlocks(m)).toEqual([
      { kind: 'text', text: 'Một hai' },
      { kind: 'tool', part: TOOL },
      { kind: 'tool', part: { ...TOOL, toolCallId: 'c2' } },
      { kind: 'text', text: 'ba' },
    ]);
  });
});
