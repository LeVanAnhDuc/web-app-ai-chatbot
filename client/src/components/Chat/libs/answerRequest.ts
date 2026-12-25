import { answerVersion, canContinue } from '@ai-chatbot/shared';
import type { AnswerRequest, ChatMessage } from '@/libs/chatTransport';

/** What the user decided about every call `answer` waits with, as it is on screen. */
export const approveRequest = (
  answer: ChatMessage,
  decisions: ReadonlyMap<string, boolean>,
): AnswerRequest => ({
  kind: 'approve',
  messageId: answer.id,
  version: answerVersion(answer.parts),
  decisions: [...decisions].map(([toolCallId, approved]) => ({ toolCallId, approved })),
});

/** Asks for `answer` again: a failed or stopped one with finished tool calls goes on after them. */
export function againRequest(answer: ChatMessage): Extract<AnswerRequest, { kind: 'again' }> {
  const { id, parts, metadata } = answer;
  const continues = metadata?.status && canContinue({ status: metadata.status, parts });
  return {
    kind: 'again',
    answerId: id,
    answerVersion: answerVersion(parts),
    ...(continues && { continues }),
  };
}
