import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ApprovalRequestDto } from './approval-request.dto.js';

const decision = (toolCallId: unknown = 'c1', approved: unknown = true) => ({
  toolCallId,
  approved,
});
const body = {
  conversationId: '11111111-1111-4111-8111-111111111111',
  messageId: 'a1',
  version: '2?',
  decisions: [decision(), decision('c2', false)],
};
const errorsOf = async (over: object) =>
  (
    await validate(plainToInstance(ApprovalRequestDto, { ...body, ...over }))
  ).map((e) => [e.property, Object.values(e.constraints!)]);

describe('ApprovalRequestDto', () => {
  it('takes a decision about each call', async () => {
    expect(await errorsOf({})).toEqual([]);
  });

  it.each<[string, object]>([
    ['conversationId', { conversationId: 'nope' }],
    ['messageId', { messageId: '' }],
    ['messageId', { messageId: 'a\u0000' }],
    ['version', { version: undefined }],
    ['version', { version: 2 }],
    ['decisions', { decisions: undefined }],
    ['decisions', { decisions: [] }],
    ['decisions', { decisions: [null] }],
    ['decisions', { decisions: [decision(1)] }],
    ['decisions', { decisions: [decision('c1', 'yes')] }],
    ['decisions', { decisions: Array.from({ length: 17 }, () => decision()) }],
  ])('refuses a wrong %s: %j', async (property, over) => {
    expect(await errorsOf(over)).toEqual([[property, ['REQUIRED']]]);
  });
});
