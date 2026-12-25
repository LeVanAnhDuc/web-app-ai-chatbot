import type { DynamicToolUIPart } from 'ai';
import {
  answerVersion,
  keptParts,
  type ErrorCode,
  type ToolOutcome,
  type ToolStepInfo,
} from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';

type Part = ChatMessage['parts'][number];

const isCall = (part: Part): part is DynamicToolUIPart => part.type === 'dynamic-tool';

/** What the server says about a call; empty when the model asked for a tool that does not exist. */
export const stepInfo = (part: DynamicToolUIPart): Partial<ToolStepInfo> =>
  (part.toolMetadata as Partial<ToolStepInfo> | undefined) ?? {};

/**
 * Whether the call goes to an app the user added by its address. A step does not say so, but
 * the server names the tools of such an app for the model after the app's id (`modelToolName`,
 * `customSource`), and those of a package after the package. It holds after the app is gone.
 */
export function isCustomApp(part: DynamicToolUIPart): boolean {
  const { pluginId } = stepInfo(part);
  return pluginId !== undefined && part.toolName.startsWith(`x${pluginId.slice(0, 8)}__`);
}

/** Neither a result nor an error yet. */
export const isOpen = (part: DynamicToolUIPart) =>
  part.state !== 'output-available' && part.state !== 'output-error';

export const isWaiting = (part: DynamicToolUIPart) =>
  part.state === 'input-available' && stepInfo(part).outcome === 'waiting';

export const hasCalls = (message: ChatMessage) => message.parts.some(isCall);

/** A call that nobody has heard the end of, and that waits for nobody. */
export const hasRunning = (message: ChatMessage) =>
  message.parts.some((part) => isCall(part) && isOpen(part) && !isWaiting(part));

/** The calls of an answer that wait for the user, in order. */
export const waitingCalls = (message: ChatMessage): DynamicToolUIPart[] =>
  message.parts.filter(isCall).filter(isWaiting);

/** Some answer still waits for the user, as far as this page knows. */
export const anyWaits = (messages: ChatMessage[]) =>
  messages.some((message) => waitingCalls(message).length > 0);

/** A cut-off call that may have changed something: nobody knows whether it did. */
export function mayHaveWritten(part: DynamicToolUIPart): boolean {
  const { access } = stepInfo(part);
  return isOpen(part) && !isWaiting(part) && (access === 'write' || access === 'delete');
}

/** What is known of the call, but not why it has no result. */
function withoutOutcome(part: DynamicToolUIPart): Partial<ToolStepInfo> {
  const info = { ...stepInfo(part) };
  delete info.outcome;
  return info;
}

/** The call as one without a result. The error text is for the model and never shown. */
function ended(part: DynamicToolUIPart, outcome?: ToolOutcome): DynamicToolUIPart {
  return {
    ...part,
    state: 'output-error',
    errorText: '',
    toolMetadata: { ...withoutOutcome(part), ...(outcome && { outcome }) },
  } as DynamicToolUIPart;
}

const mapCalls = (
  message: ChatMessage,
  to: (part: DynamicToolUIPart) => DynamicToolUIPart,
): ChatMessage => ({
  ...message,
  parts: message.parts.map((part) => (isCall(part) ? to(part) : part)),
});

/** The answer without how it ended: it is being written again. */
function reopened(message: ChatMessage): ChatMessage {
  const metadata = { ...message.metadata };
  delete metadata.status;
  delete metadata.errorCode;
  return { ...message, metadata };
}

/**
 * The answer with the user's decisions, as it looks while it goes on. A call without an
 * approval is declined.
 */
export function decideCalls(
  message: ChatMessage,
  approvals: ReadonlyMap<string, boolean>,
): ChatMessage {
  return mapCalls(reopened(message), (part) => {
    if (!isWaiting(part)) return part;
    if (!approvals.get(part.toolCallId)) return ended(part, 'denied');
    const toolMetadata = { ...withoutOutcome(part), approved: true };
    return { ...part, toolMetadata } as DynamicToolUIPart;
  });
}

/**
 * The server took a request after an answer that waited: it declined those calls without
 * telling. The last message is left alone, it may be the answer being written.
 */
export function declineWaiting(messages: ChatMessage[]): ChatMessage[] {
  const isStale = (m: ChatMessage, i: number) =>
    i < messages.length - 1 && waitingCalls(m).length > 0;
  if (!messages.some(isStale)) return messages;
  return messages.map((m, i) =>
    isStale(m, i)
      ? {
          ...mapCalls(m, (part) => (isWaiting(part) ? ended(part, 'denied') : part)),
          metadata: { ...m.metadata, status: 'complete' as const },
        }
      : m,
  );
}

/**
 * An answer that was cut off here, as the server stores it: stopped, or failed with a code.
 * Of a write that was running nobody knows the outcome; anything else that was open did not
 * run to its end.
 */
export function settleAnswer(message: ChatMessage, errorCode: ErrorCode | null): ChatMessage {
  const settled = mapCalls(message, (part) =>
    isOpen(part) ? ended(part, mayHaveWritten(part) ? 'unknown' : undefined) : part,
  );
  return {
    ...settled,
    metadata: {
      ...settled.metadata,
      ...(errorCode ? { status: 'error', errorCode } : { status: 'stopped' }),
    },
  };
}

/** The answer to go on with: what the server keeps of it, for the model that goes on. */
export function cutToKept(message: ChatMessage, modelId: string): ChatMessage {
  const open = reopened(message);
  return { ...open, parts: keptParts(message.parts), metadata: { ...open.metadata, modelId } };
}

/** Whether going on with `old` has brought nothing yet: the server then keeps the old one. */
export function addsNothing(old: ChatMessage, now: ChatMessage): boolean {
  return now.parts
    .slice(keptParts(old.parts).length)
    .every((p) => (p.type === 'text' ? p.text.trim() === '' : p.type === 'step-start'));
}

/**
 * Whether the server still has the messages of before a request for the last answer that
 * failed, rather than `now`.
 */
export function keepsOld(kept: ChatMessage[], now: ChatMessage): boolean {
  const old = kept.at(-1);
  // Nothing was replaced: a new answer that used tools is stored, to go on with.
  if (old?.role !== 'assistant') return !hasCalls(now);
  // Kept while the decisions are not accepted.
  if (old.id !== now.id || waitingCalls(old).length > 0) return true;
  return addsNothing(old, now);
}

/** The versions of the answers that used tools, by id. */
export const versionsOf = (messages: ChatMessage[]): Record<string, string> =>
  Object.fromEntries(messages.filter(hasCalls).map((m) => [m.id, answerVersion(m.parts)]));
