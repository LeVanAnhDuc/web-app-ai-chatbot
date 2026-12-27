import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { answerVersion } from '@ai-chatbot/shared';
import type { ApprovalRequestBody } from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { gone, PluginToolsService } from '../plugins/plugin-tools.service.js';
import type {
  StoredStepInfo,
  TurnTools,
} from '../plugins/plugin-tools.service.js';
import { ToolFailure } from '../plugins/tool-failure.js';
import { UsageService } from '../usage/usage.service.js';
import {
  DENIED,
  endCall,
  failCall,
  finishCall,
  isOpenCall,
  isToolPart,
  NOT_RUN,
  toStreamPart,
  UNCERTAIN,
  UNFINISHED,
} from './answer-parts.js';
import type { AnswerPart, ToolPart } from './answer-parts.js';
import { AnswerService } from './answer.service.js';
import type { OpenAnswer } from './answer.service.js';
import { ChatService } from './chat.service.js';
import type { ApprovalRequestDto } from './dto/approval-request.dto.js';
import {
  OVER_LIMIT,
  reachedApp,
  STORE_FAILED,
  TOOL_CALLS,
} from './tool-calls.js';

/** What the user decided, applied to the parts of the answer. */
interface Decided {
  /**
   * What is left if the process dies from here on: the declined calls as declined,
   * the approved ones as calls that may have run.
   */
  parts: AnswerPart[];
  declined: ToolPart[];
  /** In the order they run; `at` is the place in `parts`. */
  approved: { at: number; call: ToolPart }[];
}

/** The user allows or declines the calls an answer waits with (ADR-0019). */
@Injectable()
export class ChatApprovalService {
  /** Conversations in which an approval has the lock. */
  private readonly approving = new Set<string>();

  constructor(
    private readonly chat: ChatService,
    private readonly answers: AnswerService,
    private readonly conversations: ConversationsService,
    private readonly usage: UsageService,
    private readonly pluginTools: PluginToolsService,
  ) {}

  /**
   * Runs the approved calls and goes on in the same message. Up to the claim nothing
   * is written: a request that is refused leaves the answer waiting.
   */
  async handle(
    userId: string,
    body: ApprovalRequestDto,
    res: Response,
  ): Promise<void> {
    const startedAt = new Date();
    const { conversationId } = body;
    if (!(await this.conversations.findOwned(userId, conversationId))) {
      throw notFound();
    }
    const seen = await this.waitingAnswer(body);
    const { modelId } = seen;
    const { config, model } = this.chat.resolveModel(modelId, 'modelId');
    await this.usage.assertWithinQuota(userId, [modelId], startedAt);
    const apps = await this.pluginTools.forTurn(
      userId,
      conversationId,
      undefined,
      {
        askForWrites: madeAskingForWrites(seen.parts),
        outcomeUnknown: seen.parts.some(isUnknownWrite),
      },
    );

    const web = await this.chat.webFor(userId, conversationId);
    const office = await this.chat.office.forTurn(userId, conversationId);

    const release = this.lock(conversationId);
    try {
      // Again, now that nobody else can change it.
      const answer = await this.waitingAnswer(body);
      if (answer.modelId !== modelId) throw approvalGone();
      const decided = decide(answer.parts, body.decisions);
      const given = await this.chat.gather(userId, conversationId, config, {
        without: body.messageId,
        sent: false,
        apps,
        web,
        office,
      });
      const claimed = await this.conversations.claimWaiting(
        conversationId,
        body.messageId,
        decided.parts,
      );
      if (!claimed) throw approvalGone();
      await this.answers.send(res, {
        ...given,
        conversationId,
        answerId: body.messageId,
        regenerate: false,
        modelId,
        model,
        userId,
        startedAt,
        // The turn was counted when the question was asked.
        turns: 0,
        release,
        prepare: (open) => runApproved(decided, apps, open),
      });
    } finally {
      release();
    }
  }

  /**
   * The answer, when it is the last message and waits as the user saw it; else 409.
   * It can wait more than once, and a model may use the id of a call again: without
   * the version a late approval would allow a call that nobody was shown.
   */
  private async waitingAnswer({
    conversationId,
    messageId,
    version,
  }: ApprovalRequestDto): Promise<{ parts: AnswerPart[]; modelId: string }> {
    const last = await this.conversations.lastMessage(conversationId);
    if (
      last?.id !== messageId ||
      last.status !== 'waiting' ||
      answerVersion(last.parts) !== version
    ) {
      throw approvalGone();
    }
    return { parts: last.parts, modelId: last.modelId ?? '' };
  }

  private lock(conversationId: string): () => void {
    const release = this.chat.tryLock(conversationId);
    if (!release) {
      // Another approval is about to claim the answer: a double click, or two tabs.
      if (this.approving.has(conversationId)) throw approvalGone();
      throw new ApiException(409, { code: 'CHAT_BUSY' });
    }
    this.approving.add(conversationId);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.approving.delete(conversationId);
      release();
    };
  }
}

const approvalGone = () => new ApiException(409, { code: 'APPROVAL_GONE' });

/** The answer is a regenerated or continued one: so its rest asks for every write too. */
function madeAskingForWrites(parts: AnswerPart[]): boolean {
  return parts.some(
    (part) =>
      isOpenCall(part) &&
      (part.toolMetadata as Partial<StoredStepInfo> | undefined)?.writesAsk,
  );
}

/** A write or delete that may have been done. */
function isUnknownWrite(part: AnswerPart): boolean {
  if (!isToolPart(part)) return false;
  const { access, outcome } = (part.toolMetadata ??
    {}) as Partial<StoredStepInfo>;
  return access !== 'read' && outcome === 'unknown';
}

/** 400 unless the decisions name every call that waits exactly once. */
function decide(
  waiting: AnswerPart[],
  decisions: ApprovalRequestBody['decisions'],
): Decided {
  const approvals = new Map(decisions.map((d) => [d.toolCallId, d.approved]));
  const open = waiting.filter(isOpenCall);
  if (
    decisions.length !== open.length ||
    approvals.size !== open.length ||
    !open.every((part) => approvals.has(part.toolCallId))
  ) {
    throw new ApiException(400, {
      code: 'VALIDATION_FAILED',
      fields: { decisions: 'REQUIRED' },
    });
  }
  const decided: Decided = { parts: [], declined: [], approved: [] };
  for (const [at, part] of waiting.entries()) {
    if (!isOpenCall(part)) {
      decided.parts.push(part);
    } else if (approvals.get(part.toolCallId)) {
      const toolMetadata = { ...part.toolMetadata, approved: true };
      delete (toolMetadata as Partial<StoredStepInfo>).outcome;
      const call = { ...part, toolMetadata };
      decided.approved.push({ at, call });
      decided.parts.push(endCall(call, UNCERTAIN, 'unknown'));
    } else {
      const call = endCall(part, DENIED, 'denied');
      decided.declined.push(call);
      decided.parts.push(call);
    }
  }
  return decided;
}

/**
 * Runs the approved calls one after another, each at most once, and stores the answer
 * after each. Once the answer is stopped, out of time or cannot be stored, the rest
 * is not run.
 */
async function runApproved(
  { parts: claimed, declined, approved }: Decided,
  apps: TurnTools | undefined,
  { abort, emit, store }: OpenAnswer,
): Promise<AnswerPart[]> {
  const parts = [...claimed];
  for (const call of declined) emit(toStreamPart(call));
  const pending = new Set(approved.map(({ at }) => at));
  let reached = parts.filter(
    (p, at) => !pending.has(at) && reachedApp(p),
  ).length;
  for (const { at, call } of approved) {
    if (abort.signal.aborted) {
      parts[at] = endCall(call, NOT_RUN);
      emit(toStreamPart(parts[at]));
      continue;
    }
    if (reached >= TOOL_CALLS) {
      parts[at] = endCall(call, OVER_LIMIT);
    } else {
      emit(toStreamPart(call));
      parts[at] = await runCall(call, apps, abort.signal);
      if (reachedApp(parts[at])) reached++;
    }
    emit(toStreamPart(parts[at]));
    try {
      await store(parts);
    } catch {
      abort.abort(STORE_FAILED);
    }
  }
  return parts;
}

/** Never throws: a failure is something the model is told. */
async function runCall(
  call: ToolPart,
  apps: TurnTools | undefined,
  signal: AbortSignal,
): Promise<ToolPart> {
  const { toolName, input } = call;
  const { access, pluginId } = (call.toolMetadata ??
    {}) as Partial<StoredStepInfo>;
  try {
    if (!apps || !pluginId) throw gone();
    return finishCall(call, await apps.run(pluginId, toolName, input, signal));
  } catch (error) {
    if (error instanceof ToolFailure) return failCall(call, error);
    // Only a read that was stopped; anything else may have done something.
    return access === 'read'
      ? endCall(call, UNFINISHED)
      : endCall(call, UNCERTAIN, 'unknown');
  }
}
