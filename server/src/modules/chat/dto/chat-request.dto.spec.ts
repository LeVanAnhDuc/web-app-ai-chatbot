import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ChatRequestDto } from './chat-request.dto.js';

/** The code of `skillId`, undefined when it passes. */
function codeOf(skillId: unknown): string | undefined {
  const body = plainToInstance(ChatRequestDto, {
    conversationId: '00000000-0000-4000-8000-000000000000',
    isNew: true,
    modelId: 'm',
    trigger: 'submit-message',
    message: { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
    skillId,
  });
  const error = validateSync(body).find((e) => e.property === 'skillId');
  return error && Object.values(error.constraints!)[0];
}

describe('ChatRequestDto.skillId', () => {
  it.each([
    ['none', undefined],
    ['an own skill', '00000000-0000-4000-8000-000000000001'],
    ['a package skill', 'notion:tom-tat'],
    ['the longest package skill', `${'a'.repeat(20)}:${'b'.repeat(32)}`],
  ])('accepts %s', (_, id) => {
    expect(codeOf(id)).toBeUndefined();
  });

  it.each([
    ['a word', 'nope'],
    ['null', null],
    ['a number', 7],
    ['no package', ':tom-tat'],
    ['no name', 'notion:'],
    ['two colons', 'notion:tom:tat'],
    ['a package of 21', `${'a'.repeat(21)}:x`],
    ['a name of 33', `notion:${'b'.repeat(33)}`],
    ['capitals', 'Notion:tom-tat'],
    ['a line break after it', 'notion:tom-tat\n'],
  ])('refuses %s', (_, id) => {
    expect(codeOf(id)).toBe('SKILL_NOT_FOUND');
  });
});
