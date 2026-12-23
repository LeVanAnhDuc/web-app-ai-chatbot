import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  convertToModelMessages,
  pipeUIMessageStreamToResponse,
  streamText,
  toUIMessageStream,
} from 'ai';
import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';
import type { Response } from 'express';
import { makeTitle } from '@ai-chatbot/shared';
import type { ErrorCode } from '@ai-chatbot/shared';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import {
  mapProviderError,
  PROVIDER_TIMEOUT_REASON,
} from '../ai/provider-errors.js';
import { ApiException } from '../common/api-exception.js';
import { isUuid } from '../common/uuid.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type {
  NewUserMessage,
  SkillCopy,
  StoredAssistant,
} from '../conversations/conversations.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { SkillsService } from '../skills/skills.service.js';
import { UsersService } from '../users/users.service.js';
import { messageText } from './chat-request.dto.js';
import type { ChatRequestDto } from './chat-request.dto.js';
import { ConversationLock } from './conversation-lock.js';
import { buildContext } from './context.js';
import { buildSystemPrompt } from './system-prompt.js';

export interface ChatTimeouts {
  /** No text this long after the call started -> PROVIDER_TIMEOUT (NFR-REL-01). */
  firstTextMs: number;
  /** The whole answer may not take longer than this -> PROVIDER_TIMEOUT. */
  totalMs: number;
}

const DEFAULT_TIMEOUTS: ChatTimeouts = {
  firstTextMs: 30_000,
  totalMs: 120_000,
};

/** Abort reason of a client hang-up: a stop, never an error. */
const CLIENT_STOP = 'stopped';
const ABORTED = Symbol('aborted');

type Part = TextStreamPart<ToolSet>;

interface Turn {
  userId: string;
  conversationId: string;
  modelId: string;
  model: Parameters<typeof streamText>[0]['model'];
  messages: ModelMessage[];
  /** The system prompt; undefined sends none. */
  instructions: string | undefined;
  /** Regenerate only: the assistant message this answer may replace. */
  replaceId: string | undefined;
  regenerate: boolean;
  release: () => void;
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'P2002';
}

/** The conversation vanished mid-request (deleted concurrently): FK (P2003) or missing row (P2025). */
function isConversationGone(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'P2003' || code === 'P2025';
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger('ChatService');
  private readonly lock = new ConversationLock();
  private timeouts = DEFAULT_TIMEOUTS;

  constructor(
    private readonly catalog: ModelCatalog,
    private readonly conversations: ConversationsService,
    private readonly users: UsersService,
    private readonly skills: SkillsService,
    private readonly projects: ProjectsService,
  ) {}

  /** Test-only: shorten the provider timeouts; no argument restores the defaults. */
  setTimeoutsForTests(timeouts?: ChatTimeouts): void {
    this.timeouts = timeouts ?? DEFAULT_TIMEOUTS;
  }

  /**
   * Design 5.3, in order: validate -> ownership -> lock -> save/answer. Anything
   * thrown before the stream starts becomes a JSON error; once it has started
   * the outcome is persisted and reported inside the stream.
   */
  async handle(
    userId: string,
    body: ChatRequestDto,
    res: Response,
  ): Promise<void> {
    const resolved = this.catalog.resolve(body.modelId);
    if (!resolved) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { modelId: 'MODEL_UNAVAILABLE' },
      });
    }
    const id = body.conversationId;
    const regenerate = body.trigger === 'regenerate-message';
    const message = regenerate ? undefined : body.message!;

    const turn: NewUserMessage | undefined = message && {
      id: message.id,
      text: messageText(message),
      skill: await this.skillFor(userId, id, message.id, body.skillId),
    };
    // A conversation created here already holds its first user message.
    const userSaved = await this.ensureOwned(
      userId,
      id,
      body.isNew ? turn : undefined,
      body.projectId,
    );

    if (!this.lock.tryAcquire(id)) {
      throw new ApiException(409, { code: 'CHAT_BUSY' });
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.lock.release(id);
    };

    try {
      let replaceId: string | undefined;
      if (turn) {
        if (body.replaceFrom) {
          await this.replaceUserTurn(id, turn, body.replaceFrom, {
            removes: body.removes!,
            keepSkill: body.keepSkill ?? false,
          });
        } else if (!userSaved) {
          await this.saveUserTurn(id, turn);
        }
      } else {
        const last = await this.conversations.lastMessage(id);
        if (!last) throw new ApiException(400, { code: 'VALIDATION_FAILED' });
        if (last.role === 'assistant') replaceId = last.id;
      }

      const stored = await this.conversations.loadContext(id);
      // At least the message above was there: the conversation was just deleted.
      if (stored.length === 0)
        throw new ApiException(404, { code: 'NOT_FOUND' });
      const history = stored.filter((m) => m.id !== replaceId);
      const context = buildContext(history, resolved.config.contextChars);
      if (context.length === 0) {
        throw new ApiException(400, { code: 'VALIDATION_FAILED' });
      }

      await this.answer(res, {
        userId,
        conversationId: id,
        modelId: body.modelId,
        model: resolved.model,
        messages: await convertToModelMessages(context),
        instructions: await this.instructionsFor(
          userId,
          id,
          turn !== undefined,
        ),
        replaceId,
        regenerate,
        release,
      });
    } finally {
      release();
    }
  }

  /**
   * The system prompt of this turn. Everything in it is read on every turn, so a
   * change applies to the very next answer; the project comes from the stored
   * conversation, never from the request. `sent`: this turn sends a message.
   */
  private async instructionsFor(
    userId: string,
    conversationId: string,
    sent: boolean,
  ): Promise<string | undefined> {
    const ref = await this.conversations.projectOf(conversationId);
    const project = ref && (await this.projects.loadForPrompt(ref.id));
    // The conversation, or its project, was deleted since the message was stored.
    if (ref === undefined || (ref && !project)) {
      throw new ApiException(404, { code: 'NOT_FOUND' });
    }
    if (ref && sent) await this.projects.touch(ref.id);
    return buildSystemPrompt({
      accountInstructions:
        project?.useAccountInstructions === false
          ? undefined
          : await this.users.getInstructions(userId),
      project: project ?? undefined,
      skill: await this.conversations.lastUserSkill(conversationId),
    });
  }

  /**
   * The copy to store with a new message that calls a skill. A retry of a
   * message that is already stored keeps the copy it was stored with, so there
   * the skill may be gone by now.
   */
  private async skillFor(
    userId: string,
    conversationId: string,
    messageId: string,
    skillId: string | undefined,
  ): Promise<SkillCopy | undefined> {
    if (skillId === undefined) return undefined;
    const skill = await this.skills.findOwned(userId, skillId);
    if (skill) return { name: skill.name, instructions: skill.instructions };
    // Ownership first: findMessage alone would tell whether an id exists in
    // someone else's conversation.
    const stored =
      (await this.conversations.findOwned(userId, conversationId)) &&
      (await this.conversations.findMessage(conversationId, messageId));
    if (stored) return undefined;
    throw new ApiException(400, {
      code: 'VALIDATION_FAILED',
      fields: { skillId: 'SKILL_NOT_FOUND' },
    });
  }

  /**
   * Creates the conversation together with its first message when `first` is
   * given (`isNew` submit) - one transaction, so a failure leaves no empty
   * conversation. Every other absent case is a 404, and so is a `projectId` that
   * is not the user's; it is only looked at here, when the conversation is
   * created. Returns true when the first message was stored here.
   */
  private async ensureOwned(
    userId: string,
    id: string,
    first: NewUserMessage | undefined,
    projectId: unknown,
  ): Promise<boolean> {
    if (await this.conversations.findOwned(userId, id)) return false;
    if (!first) throw new ApiException(404, { code: 'NOT_FOUND' });
    const project =
      projectId === undefined || projectId === null
        ? undefined
        : isUuid(projectId) &&
          (await this.projects.findOwned(userId, projectId));
    if (project === false || project === null) {
      throw new ApiException(404, { code: 'NOT_FOUND' });
    }
    try {
      await this.conversations.createWithFirstMessage(
        userId,
        id,
        makeTitle(first.text),
        first,
        project?.id,
      );
      return true;
    } catch (err) {
      // The project was deleted since the check above.
      if (isConversationGone(err)) {
        throw new ApiException(404, { code: 'NOT_FOUND' });
      }
      if (!isUniqueViolation(err)) throw err;
      // The id exists: ours when a parallel first send just created it, else
      // another user's - which must look exactly like "not found".
      if (!(await this.conversations.findOwned(userId, id))) {
        throw new ApiException(404, { code: 'NOT_FOUND' });
      }
      return false;
    }
  }

  /**
   * Edit: the new message takes the place of the target and of everything after
   * it. A target that is already gone means an earlier attempt went through, so
   * the request goes on like any retry of the new message (NFR-REL-02) - before
   * looking at `removes`, which that attempt already acted on. Otherwise nothing
   * is deleted unless the client knows all of it (invariant 19).
   */
  private async replaceUserTurn(
    conversationId: string,
    turn: NewUserMessage,
    targetId: string,
    { removes, keepSkill }: { removes: string[]; keepSkill: boolean },
  ): Promise<void> {
    const target = await this.conversations.findMessage(
      conversationId,
      targetId,
    );
    if (target?.role === 'assistant') {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { replaceFrom: 'REQUIRED' },
      });
    }
    if (
      target &&
      (await this.conversations.hasUnseenAfter(
        conversationId,
        target.seq,
        removes,
      ))
    ) {
      throw new ApiException(409, { code: 'CONVERSATION_CHANGED' });
    }
    const outcome = await this.storing(() =>
      this.conversations.replaceFromMessage(
        conversationId,
        targetId,
        turn,
        keepSkill,
      ),
    );
    if (outcome === 'replaced') return;
    if (!(await this.conversations.findMessage(conversationId, turn.id))) {
      throw new ApiException(404, { code: 'NOT_FOUND' });
    }
    await this.saveUserTurn(conversationId, turn);
  }

  /** Idempotent by message id (NFR-REL-02). */
  private async saveUserTurn(
    conversationId: string,
    turn: NewUserMessage,
  ): Promise<void> {
    // Ids are scoped to the conversation, so this can only ever see our own.
    const existing = await this.conversations.findMessage(
      conversationId,
      turn.id,
    );
    if (existing) {
      const answered = await this.conversations.hasAssistantAfter(
        conversationId,
        existing.seq,
      );
      if (answered) throw new ApiException(409, { code: 'CHAT_DUPLICATE' });
      return; // stored, but never answered: answer it, do not store it twice
    }
    await this.storing(() =>
      this.conversations.saveUserMessage(conversationId, turn),
    );
  }

  /** Runs a write of a user message, turning what a race can break into API errors. */
  private async storing<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ApiException(409, { code: 'CHAT_DUPLICATE' });
      }
      if (isConversationGone(err)) {
        throw new ApiException(404, { code: 'NOT_FOUND' });
      }
      throw err;
    }
  }

  /**
   * Streams the answer to `res` and persists the outcome before the stream is
   * closed, so a client that reacts to the end of the stream (reload, next
   * message) always sees the stored state and a free lock.
   */
  private async answer(res: Response, turn: Turn): Promise<void> {
    const abort = new AbortController();
    const { signal } = abort;
    const assistantId = randomUUID();
    let finished = false;
    let clientGone = false;

    // The client may have hung up while we were saving / loading: 'close' has
    // already fired and will not fire again, so treat it as a stop right here.
    if (res.destroyed || res.writableEnded) abort.abort(CLIENT_STOP);

    const result = streamText({
      model: turn.model,
      messages: turn.messages,
      instructions: turn.instructions,
      abortSignal: signal,
      // A free tier that says 429 will say it again: tell the user right away
      // instead of retrying behind their back (they have "Thử lại").
      maxRetries: 0,
      // The default handler prints the raw provider error (NFR-SEC-02).
      onError: () => undefined,
    });

    // Armed only after streamText, with no await in between, so no hang-up
    // can slip between the check above and the listener.
    const onClose = () => {
      if (!finished) abort.abort(CLIENT_STOP);
    };
    res.on('close', onClose);
    const timeoutAbort = () => abort.abort(PROVIDER_TIMEOUT_REASON);
    const firstTextTimer = setTimeout(timeoutAbort, this.timeouts.firstTextMs);
    const totalTimer = setTimeout(timeoutAbort, this.timeouts.totalMs);

    let out!: ReadableStreamDefaultController<Part>;
    const parts = new ReadableStream<Part>({
      start(controller) {
        out = controller;
      },
      cancel() {
        clientGone = true;
        if (!finished) abort.abort(CLIENT_STOP);
      },
    });
    const emit = (part: Part) => {
      if (clientGone) return;
      try {
        out.enqueue(part);
      } catch {
        clientGone = true;
      }
    };

    pipeUIMessageStreamToResponse({
      response: res,
      stream: toUIMessageStream({
        stream: parts,
        // Reasoning is neither shown nor stored (spec 5.3).
        sendReasoning: false,
        generateMessageId: () => assistantId,
        messageMetadata: ({ part }) =>
          part.type === 'start' ? { modelId: turn.modelId } : undefined,
        // Only the code leaves the server: no provider text, no key.
        onError: (error) => mapProviderError(error),
      }),
    }).catch(() => undefined);

    const aborted = new Promise<typeof ABORTED>((resolve) => {
      if (signal.aborted) resolve(ABORTED);
      else
        signal.addEventListener('abort', () => resolve(ABORTED), {
          once: true,
        });
    });

    let text = '';
    let failure: { error: unknown } | undefined;
    let deferredFinish: Part | undefined;
    const reader = result.stream.getReader();
    try {
      for (;;) {
        const next = await Promise.race([reader.read(), aborted]);
        if (next === ABORTED || next.done) break;
        const part = next.value;
        if (part.type === 'text-delta') {
          if (part.text.length > 0) {
            text += part.text;
            clearTimeout(firstTextTimer);
          }
          emit(part);
        } else if (part.type === 'error') {
          failure = { error: part.error };
          emit(part);
        } else if (part.type === 'finish') {
          deferredFinish = part; // sent after the outcome is stored
        } else if (part.type !== 'abort') {
          emit(part);
        }
      }
    } catch (error) {
      failure = { error };
      // Same as the error part above: the client must hear about it too.
      emit({ type: 'error', error });
    } finally {
      void reader.cancel().catch(() => undefined);
    }
    clearTimeout(firstTextTimer);
    clearTimeout(totalTimer);

    let status: StoredAssistant['status'];
    let errorCode: ErrorCode | undefined;
    if (signal.aborted && signal.reason === PROVIDER_TIMEOUT_REASON) {
      status = 'error';
      errorCode = 'PROVIDER_TIMEOUT';
      emit({ type: 'error', error: PROVIDER_TIMEOUT_REASON });
    } else if (signal.aborted) {
      status = 'stopped';
    } else if (failure) {
      status = 'error';
      errorCode = mapProviderError(failure.error);
    } else {
      status = 'complete';
    }
    if (errorCode) {
      const raw = (failure?.error as { statusCode?: unknown } | undefined)
        ?.statusCode;
      this.logger.warn(
        `model=${turn.modelId} code=${errorCode}${typeof raw === 'number' ? ` status=${raw}` : ''}`,
      );
    }

    await this.persist(turn, {
      id: assistantId,
      // jsonb rejects U+0000 and lone surrogates: without this the answer is lost.
      text: text.replaceAll('\u0000', '').toWellFormed(),
      modelId: turn.modelId,
      status,
      ...(errorCode ? { errorCode } : {}),
    });

    finished = true;
    res.off('close', onClose);
    turn.release();
    if (deferredFinish && status === 'complete') emit(deferredFinish);
    try {
      out.close();
    } catch {
      // the client hung up and the stream is already cancelled
    }
  }

  /**
   * Regenerate only swaps the old answer for one that is worth keeping
   * (complete, or stopped with text); a failed or empty retry leaves the old
   * row alone (spec 5.3, FR-06). Never throws: the client already has its answer.
   */
  private async persist(turn: Turn, msg: StoredAssistant): Promise<void> {
    try {
      if (!turn.regenerate) {
        await this.conversations.saveAssistant(turn.conversationId, msg);
      } else if (turn.replaceId) {
        const keep =
          msg.status === 'complete' ||
          (msg.status === 'stopped' && msg.text.length > 0);
        if (keep) {
          await this.conversations.replaceLastAssistant(
            turn.conversationId,
            turn.replaceId,
            msg,
          );
        }
      } else if (msg.status !== 'error') {
        await this.conversations.saveAssistant(turn.conversationId, msg);
      }
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      // P2003 / P2025: the conversation was deleted while streaming - expected.
      if (code === 'P2003' || code === 'P2025') {
        this.logger.log(
          `conversation ${turn.conversationId} was deleted during the stream; answer not stored`,
        );
      } else {
        this.logger.error(
          `could not store the answer (${typeof code === 'string' ? code : 'unknown'})`,
        );
      }
    }
  }
}
