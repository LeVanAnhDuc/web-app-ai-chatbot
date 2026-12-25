import { answerVersion, canContinue, hasWrites } from '@ai-chatbot/shared';
import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';
import { toolPart, waitingPart, writePart } from '@/test/chat';
import {
  cutToKept,
  decideCalls,
  declineWaiting,
  keepsOld,
  settleAnswer,
  stepInfo,
  versionsOf,
  waitingCalls,
} from './answerState';

const step = { type: 'step-start' as const };
const text = (value: string) => ({ type: 'text' as const, text: value });
const answer = (parts: ChatMessage['parts'], metadata: ChatMessage['metadata'] = {}) =>
  ({ id: 'a1', role: 'assistant', parts, metadata: { modelId: 'm1', ...metadata } }) as ChatMessage;
const user: ChatMessage = { id: 'u1', role: 'user', parts: [text('hỏi')] };
const outcomes = (m: ChatMessage) =>
  m.parts.map((p) =>
    p.type === 'dynamic-tool' ? `${p.state} ${stepInfo(p).outcome ?? '-'}` : p.type,
  );

describe('answerState', () => {
  it('decideCalls: allowed calls run, the others are declined, the status goes', () => {
    const before = answer([step, toolPart(), waitingPart(), waitingPart({ toolCallId: 'w2' })], {
      status: 'waiting',
    });
    const after = decideCalls(before, new Map([['w1', true]]));
    expect(outcomes(after)).toEqual([
      'step-start',
      'output-available -',
      'input-available -',
      'output-error denied',
    ]);
    expect(after.metadata).toEqual({ modelId: 'm1' });
    expect(waitingCalls(after)).toEqual([]);
    expect(waitingCalls(before)).toHaveLength(2);
  });

  it('declineWaiting: every message but the last, and the same list when nothing waits', () => {
    const waiting = answer([waitingPart()], { status: 'waiting' });
    const [first, , last] = declineWaiting([waiting, user, { ...waiting, id: 'a2' }]);
    expect(outcomes(first)).toEqual(['output-error denied']);
    expect(first.metadata?.status).toBe('complete');
    expect(outcomes(last)).toEqual(['input-available waiting']);
    const plain = [answer([text('đáp')]), user];
    expect(declineWaiting(plain)).toBe(plain);
  });

  it('settleAnswer: a cut-off write is unknown, a read or a call that waits just failed', () => {
    const running = waitingPart({ toolCallId: 'w2' }, { outcome: undefined });
    const cut = settleAnswer(
      answer([
        toolPart({ state: 'input-available', output: undefined }),
        waitingPart(),
        running,
        writePart({ toolCallId: 'w3' }),
      ]),
      null,
    );
    expect(outcomes(cut)).toEqual([
      'output-error -',
      'output-error -',
      'output-error unknown',
      'output-available -',
    ]);
    expect(cut.metadata).toEqual({ modelId: 'm1', status: 'stopped' });
    expect(canContinue({ status: 'stopped', parts: cut.parts })).toBe(true);
    expect(hasWrites(cut.parts)).toBe(true);
    expect(answerVersion(cut.parts)).toBe('4');
  });

  it('settleAnswer keeps the code of a failure', () => {
    expect(settleAnswer(answer([toolPart()]), 'PROVIDER_TIMEOUT').metadata).toMatchObject({
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
  });

  it('cutToKept: up to the last call, for the model that goes on', () => {
    const cut = cutToKept(
      answer([toolPart(), text('dở')], { status: 'error', errorCode: 'INTERNAL' }),
      'm2',
    );
    expect(cut.parts).toHaveLength(1);
    expect(cut.metadata).toEqual({ modelId: 'm2' });
  });

  it.each([
    ['a question whose new answer has only text', [user], answer([text('d')]), true],
    ['a question whose new answer used a tool', [user], answer([toolPart()]), false],
    ['another answer', [user, { ...answer([text('cũ')]), id: 'old' }], answer([text('m')]), true],
    [
      'gone on with, nothing new',
      [user, answer([toolPart(), text('cũ')])],
      answer([toolPart(), step, text(' ')]),
      true,
    ],
    [
      'gone on with, new text',
      [user, answer([toolPart(), text('cũ')])],
      answer([toolPart(), text('mới')]),
      false,
    ],
  ])('keepsOld: %s', (_, kept, now, old) => {
    expect(keepsOld(kept, now)).toBe(old);
  });

  it('versionsOf names only answers with tools', () => {
    expect(
      versionsOf([user, answer([waitingPart()]), { ...answer([text('đáp')]), id: 'a2' }]),
    ).toEqual({ a1: '1?' });
  });
});
