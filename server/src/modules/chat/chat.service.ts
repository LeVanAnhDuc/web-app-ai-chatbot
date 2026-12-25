import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  convertToModelMessages,
  pipeUIMessageStreamToResponse,
  toUIMessageStream,
} from 'ai';
import type { Response } from 'express';
import { makeTitle } from '@ai-chatbot/shared';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type {
  NewUserMessage,
  SkillCopy,
  StoredAssistant,
} from '../conversations/conversations.service.js';
import { PluginToolsService } from '../plugins/plugin-tools.service.js';
import type { TurnTools } from '../plugins/plugin-tools.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { SkillsService } from '../skills/skills.service.js';
import { UsageService } from '../usage/usage.service.js';
import type { UsageEntry } from '../usage/usage.service.js';
import { UsersService } from '../users/users.service.js';
import {
  answerErrorCode,
  CLIENT_STOP,
  DEFAULT_TIMEOUTS,
  hungUp,
  logStoreFailure,
  runAnswer,
} from './answer-stream.js';
import type { ChatTimeouts, ModelCall, Part } from './answer-stream.js';
import { messageText } from './dto/chat-request.dto.js';
import type { ChatRequestDto, TurnRequestDto } from './dto/chat-request.dto.js';
import { ConversationLock } from './conversation-lock.js';
import { buildContext } from './context.js';
import { buildSystemPrompt } from './system-prompt.js';

/** What `runTurn` reads: a plain question, plus what only `POST /chat` may ask for. */
type TurnBody = TurnRequestDto &
  Partial<
    Pick<ChatRequestDto, 'trigger' | 'replaceFrom' | 'removes' | 'keepSkill'>
  >;

/** A turn whose question is stored and whose conversation is locked. */
export interface OpenTurn extends Pick<
  ModelCall,
  'messages' | 'instructions' | 'tools'
> {
  conversationId: string;
  /** Regenerate only: the assistant message this answer may replace. */
  replaceId: string | undefined;
  regenerate: boolean;
  release: () => void;
}

type Turn = OpenTurn & ModelCall & Pick<UsageEntry, 'userId' | 'startedAt'>;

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
  /** Also those of a comparison. */
  timeouts = DEFAULT_TIMEOUTS;

  constructor(
    private readonly catalog: ModelCatalog,
    private readonly conversations: ConversationsService,
    private readonly users: UsersService,
    private readonly skills: SkillsService,
    private readonly projects: ProjectsService,
    private readonly usage: UsageService,
    private readonly pluginTools: PluginToolsService,
  ) {}

  /** Test-only: shorten the provider timeouts; no argument restores the defaults. */
  setTimeoutsForTests(timeouts?: Partial<ChatTimeouts>): void {
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };
  }

  /**
   * Design 5.3, in order: validate -> quota -> apps -> ownership -> lock -> save/answer.
   * Anything thrown before the stream starts becomes a JSON error; once it has
   * started the outcome is persisted and reported inside the stream.
   */
  async handle(
    userId: string,
    body: ChatRequestDto,
    res: Response,
  ): Promise<void> {
    const startedAt = new Date();
    const { modelId } = body;
    const { config, model } = this.resolveModel(modelId, 'modelId');
    // Before anything is stored, edited or deleted (invariant 24).
    await this.usage.assertWithinQuota(userId, [modelId], startedAt);
    const apps = await this.pluginTools.forTurn(
      userId,
      body.conversationId,
      body.pluginsOff ?? undefined,
    );
    await this.runTurn(
      userId,
      body,
      config.contextChars,
      (turn) =>
        this.answer(res, { ...turn, modelId, model, userId, startedAt }),
      apps,
    );
  }

  /** The model behind an id, or 400 on the request `field` that named it. */
  resolveModel(modelId: string, field: 'modelId' | 'modelIds') {
    const resolved = this.catalog.resolve(modelId);
    if (!resolved) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { [field]: 'MODEL_UNAVAILABLE' },
      });
    }
    return resolved;
  }

  /**
   * Everything around the answer, the same for one model and for two: stores the
   * question, takes the lock and gathers what the models are given. `answer` runs
   * inside the lock and may release it early. `apps` is what the turn may use.
   */
  async runTurn(
    userId: string,
    body: TurnBody,
    contextChars: number,
    answer: (turn: OpenTurn) => Promise<void>,
    apps?: TurnTools,
  ): Promise<void> {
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
      body.pluginsOff ?? undefined,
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
      // The user has to pick first. An edit may go on: it takes the pair away.
      if (
        !body.replaceFrom &&
        (await this.conversations.pendingCompare(id)) !== null
      ) {
        throw new ApiException(409, { code: 'COMPARE_PENDING' });
      }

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
      const context = buildContext(history, contextChars);
      if (context.length === 0) {
        throw new ApiException(400, { code: 'VALIDATION_FAILED' });
      }

      await answer({
        conversationId: id,
        messages: await convertToModelMessages(context),
        instructions: await this.instructionsFor(
          userId,
          id,
          turn !== undefined,
          apps?.names,
        ),
        ...(apps && { tools: apps.tools }),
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
    apps: string[] | undefined,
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
      apps,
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
   * is not the user's; it and `pluginsOff` are only looked at here, when the
   * conversation is created. Returns true when the first message was stored here.
   */
  private async ensureOwned(
    userId: string,
    id: string,
    first: NewUserMessage | undefined,
    projectId: unknown,
    pluginsOff: string[] | undefined,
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
        pluginsOff,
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
   * Streams the answer to `res`, persists the outcome and counts it before the
   * client is told how it ended, so one that reacts to that (reload, next
   * message, try again) always sees the stored state and a free lock.
   */
  private async answer(res: Response, turn: Turn): Promise<void> {
    const abort = new AbortController();
    const assistantId = randomUUID();
    let finished = false;
    let clientGone = false;

    // The client may have hung up while we were saving / loading: treat it as a
    // stop right here. No await until the listener is there, so none slips through.
    if (hungUp(res)) abort.abort(CLIENT_STOP);
    const onClose = () => {
      if (!finished) abort.abort(CLIENT_STOP);
    };
    res.on('close', onClose);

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
        onError: (error) => answerErrorCode(error),
        // Those of a tool are the text the model was given, as it is stored.
        redactToolErrors: false,
      }),
    }).catch(() => undefined);

    const { last, usage, ...ended } = await runAnswer(turn, {
      abort,
      timeouts: this.timeouts,
      emit,
      logger: this.logger,
    });
    await this.persist(turn, {
      id: assistantId,
      modelId: turn.modelId,
      ...ended,
    });
    await this.usage.record({ ...turn, usage });

    finished = true;
    res.off('close', onClose);
    turn.release();
    if (last) emit(last);
    try {
      out.close();
    } catch {
      // the client hung up and the stream is already cancelled
    }
  }

  /**
   * Regenerate only swaps the old answer for one that is worth keeping
   * (complete, waiting, or stopped with text); a failed or empty retry leaves the old
   * row alone (spec 5.3, FR-06). Never throws: the client already has its answer.
   */
  private async persist(turn: Turn, msg: StoredAssistant): Promise<void> {
    try {
      if (!turn.regenerate) {
        await this.conversations.saveAssistant(turn.conversationId, msg);
      } else if (turn.replaceId) {
        const keep =
          msg.status === 'complete' ||
          msg.status === 'waiting' ||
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
      logStoreFailure(this.logger, turn.conversationId, err);
    }
  }
}
