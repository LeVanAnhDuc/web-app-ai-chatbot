import { Injectable } from '@nestjs/common';
import { convertToModelMessages } from 'ai';
import type { ModelMessage, ToolSet } from 'ai';
import type { Response } from 'express';
import {
  answerVersion,
  canContinue,
  hasWrites,
  keptParts,
  makeTitle,
} from '@ai-chatbot/shared';
import { AttachmentsService } from '../attachments/attachments.service.js';
import type { FilePart } from '../attachments/attachments.service.js';
import { OfficeToolsService } from '../attachments/office-tools.service.js';
import { REFERENCE_CHARS_DEFAULT } from '../ai/models.config.js';
import type { ModelConfig } from '../ai/models.config.js';
import { ModelCatalog } from '../ai/model-catalog.service.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { PageEditsService } from '../conversations/page-edits.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type {
  NewUserMessage,
  SkillCopy,
} from '../conversations/conversations.service.js';
import { PluginsService } from '../plugins/plugins.service.js';
import { PluginToolsService } from '../plugins/plugin-tools.service.js';
import type { TurnTools } from '../plugins/plugin-tools.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { SkillsService } from '../skills/skills.service.js';
import { UsageService } from '../usage/usage.service.js';
import { UsersService } from '../users/users.service.js';
import { WebToolsService } from '../web/web-tools.service.js';
import { hasTools } from './answer-parts.js';
import { DEFAULT_TIMEOUTS } from './answer-stream.js';
import type { ChatTimeouts, ModelCall } from './answer-stream.js';
import { AnswerService } from './answer.service.js';
import type { OpenTurn, StandIn } from './answer.service.js';
import { FailedModels } from './failed-models.js';
import { pickStandIns } from './stand-ins.js';
import { messageText } from './dto/chat-request.dto.js';
import type { ChatRequestDto, TurnRequestDto } from './dto/chat-request.dto.js';
import { ConversationLock } from './conversation-lock.js';
import { buildContext, fileText, withPageEdits } from './context.js';
import { buildSystemPrompt } from './system-prompt.js';

/** What `runTurn` reads: a plain question, plus what only `POST /chat` may ask for. */
type TurnBody = TurnRequestDto &
  Partial<
    Pick<
      ChatRequestDto,
      | 'trigger'
      | 'replaceFrom'
      | 'removes'
      | 'versions'
      | 'keepSkill'
      | 'answerId'
      | 'answerVersion'
      | 'continues'
      | 'webSearch'
    >
  >;

/** The tools of a turn: those of the apps, for the web, and for Word and Excel files. */
export interface GivenTools {
  apps?: TurnTools;
  web?: ToolSet;
  office?: ToolSet;
}

/** How much of the conversation a model is given. */
export type ContextLimits = Pick<
  ModelConfig,
  'contextChars' | 'referenceChars' | 'images'
>;

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'P2002';
}

export function skillNotFound(): ApiException {
  return new ApiException(400, {
    code: 'VALIDATION_FAILED',
    fields: { skillId: 'SKILL_NOT_FOUND' },
  });
}

/** The conversation vanished mid-request (deleted concurrently): FK (P2003) or missing row (P2025). */
function isConversationGone(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'P2003' || code === 'P2025';
}

/** The app is in Vietnamese only (NFR-I18N-01), and so is its day. */
const today = () =>
  new Date().toLocaleDateString('en-GB', {
    dateStyle: 'full',
    timeZone: 'Asia/Ho_Chi_Minh',
  });

@Injectable()
export class ChatService {
  private readonly lock = new ConversationLock();

  constructor(
    private readonly catalog: ModelCatalog,
    private readonly conversations: ConversationsService,
    private readonly pageEdits: PageEditsService,
    private readonly users: UsersService,
    private readonly skills: SkillsService,
    private readonly projects: ProjectsService,
    private readonly usage: UsageService,
    private readonly plugins: PluginsService,
    private readonly pluginTools: PluginToolsService,
    private readonly web: WebToolsService,
    private readonly attachments: AttachmentsService,
    readonly office: OfficeToolsService,
    private readonly answers: AnswerService,
    private readonly failed: FailedModels,
  ) {}

  /** Test-only: shorten the provider timeouts; no argument restores the defaults. */
  setTimeoutsForTests(timeouts?: Partial<ChatTimeouts>): void {
    this.answers.timeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };
  }

  /** Also those of a comparison. */
  get timeouts(): ChatTimeouts {
    return this.answers.timeouts;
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
    const hasImage = await this.checkFiles(userId, body, [config]);
    const apps = config.chatOnly
      ? undefined
      : await this.pluginTools.forTurn(
          userId,
          body.conversationId,
          body.pluginsOff ?? undefined,
          // Whatever ran for the old answer may be asked for again.
          { askForWrites: body.trigger === 'regenerate-message' },
        );
    // Going on is with what the answer was begun with.
    const wanted = body.continues ? undefined : body.webSearch;
    const web = config.chatOnly
      ? undefined
      : await this.webFor(userId, body.conversationId, wanted);
    const office = config.chatOnly
      ? undefined
      : await this.office.forTurn(
          userId,
          body.conversationId,
          body.message && messageText(body.message),
          body.attachments,
        );
    // Going on is with what the model did; another one starts from the question.
    const standIns =
      body.fallback && !body.continues
        ? await this.standInsFor(
            userId,
            config,
            {
              tools: [apps, web, office].some((t) => t !== undefined),
              images: hasImage,
            },
            startedAt,
          )
        : [];
    await this.runTurn(
      userId,
      body,
      config,
      (turn) =>
        this.answers.send(res, {
          ...turn,
          standIns: standIns.map(
            ({ config: other, model: otherModel }): StandIn => ({
              modelId: other.id,
              model: otherModel,
              chatOnly: other.chatOnly,
              messages: () =>
                this.messagesFor(body.conversationId, other, turn.replaceId),
            }),
          ),
          modelId,
          model,
          chatOnly: config.chatOnly,
          userId,
          startedAt,
        }),
      { apps, web, office },
    );
  }

  /**
   * Before anything is stored: 400 unless the files of the message may be used, and
   * every model sees the images among them. Tells whether the question has one.
   */
  async checkFiles(
    userId: string,
    body: TurnBody,
    models: ModelConfig[],
  ): Promise<boolean> {
    const { conversationId, message, replaceFrom, attachments } = body;
    const hasImage =
      body.trigger === 'regenerate-message'
        ? await this.attachments.lastHasImage(userId, conversationId)
        : await this.attachments.assertUsable(
            userId,
            attachments ?? [],
            conversationId,
            [message!.id, ...(replaceFrom ? [replaceFrom] : [])],
          );
    if (hasImage && !models.every((model) => model.images)) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { modelId: 'MODEL_NO_IMAGES' },
      });
    }
    return hasImage;
  }

  /** The web tools, when the user wants them: as asked for, or else as stored. */
  async webFor(
    userId: string,
    conversationId: string,
    wanted?: boolean,
  ): Promise<ToolSet | undefined> {
    const on =
      wanted ?? (await this.conversations.webSearchOf(userId, conversationId));
    return on ? this.web.toolsFor(conversationId) : undefined;
  }

  /** The models that may answer when `chosen` fails. */
  private async standInsFor(
    userId: string,
    chosen: ModelConfig,
    needs: { tools: boolean; images: boolean },
    now: Date,
  ) {
    const able = this.catalog.available().flatMap(({ id }) => {
      const found = this.catalog.resolve(id);
      if (!found) return [];
      const { chatOnly, images } = found.config;
      return (needs.tools && chatOnly) || (needs.images && !images)
        ? []
        : [found];
    });
    const usedUp = await this.usage.usedUp(
      userId,
      able.map((m) => m.config.id),
      now,
    );
    const picked = pickStandIns(
      chosen,
      able.map((m) => m.config).filter((c) => !usedUp.includes(c.id)),
      (id) => this.failed.recently(id),
    );
    return picked.map((c) => able.find((m) => m.config === c)!);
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
   * Takes the conversation until the returned function is called, which may happen
   * more than once. Undefined when another turn has it.
   */
  tryLock(id: string): (() => void) | undefined {
    if (!this.lock.tryAcquire(id)) return undefined;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.lock.release(id);
    };
  }

  /**
   * Everything around the answer, the same for one model and for two: stores the
   * question, takes the lock and gathers what the models are given. `answer` runs
   * inside the lock and may release it early. `tools` is what the turn may use.
   */
  async runTurn(
    userId: string,
    body: TurnBody,
    limits: ContextLimits,
    answer: (turn: OpenTurn) => Promise<void>,
    tools: GivenTools = {},
  ): Promise<void> {
    const id = body.conversationId;
    const regenerate = body.trigger === 'regenerate-message';
    const message = regenerate ? undefined : body.message!;

    const turn: NewUserMessage | undefined = message && {
      id: message.id,
      text: messageText(message),
      skill: await this.skillFor(userId, id, message.id, body.skillId),
      attachments: body.attachments,
    };
    // A conversation created here already holds its first user message.
    const userSaved = await this.ensureOwned(
      userId,
      id,
      body.isNew ? turn : undefined,
      body.projectId,
      body.pluginsOff ?? undefined,
    );

    const release = this.tryLock(id);
    if (!release) throw new ApiException(409, { code: 'CHAT_BUSY' });

    try {
      // The user has to pick first. An edit may go on: it takes the pair away.
      if (
        !body.replaceFrom &&
        (await this.conversations.pendingCompare(id)) !== null
      ) {
        throw new ApiException(409, { code: 'COMPARE_PENDING' });
      }

      let old: Awaited<ReturnType<ChatService['oldAnswer']>> = {};
      if (!turn) {
        old = await this.oldAnswer(id, body);
      } else if (body.replaceFrom) {
        await this.replaceUserTurn(id, turn, body.replaceFrom, {
          removes: body.removes!,
          versions: body.versions ?? {},
          keepSkill: body.keepSkill ?? false,
        });
      } else if (!userSaved) {
        await this.saveUserTurn(id, turn);
      }

      if (body.webSearch !== undefined && !body.continues) {
        await this.conversations.setWebSearch(id, body.webSearch);
      }
      const given = await this.gather(userId, id, limits, {
        without: old.answerId ?? old.replaceId,
        sent: turn !== undefined,
        ...tools,
      });
      await answer({
        ...given,
        ...old,
        conversationId: id,
        regenerate,
        release,
      });
    } finally {
      release();
    }
  }

  /**
   * Regenerate: what becomes of the last answer. Either the new one goes on in it
   * (`answerId`, `resume`) or takes its place once it is worth it (`replaceId`);
   * neither when the last question has no answer. An answer with tools is only
   * touched when the client has seen it as it is now, and one that wrote is never repeated.
   */
  private async oldAnswer(
    conversationId: string,
    body: Pick<TurnBody, 'answerId' | 'answerVersion' | 'continues'>,
  ): Promise<Pick<OpenTurn, 'answerId' | 'resume' | 'replaceId'>> {
    const last = await this.conversations.lastMessage(conversationId);
    if (!last) throw new ApiException(400, { code: 'VALIDATION_FAILED' });
    const answered = last.role === 'assistant';
    const { continues } = body;
    const unseen =
      answered &&
      hasTools(last.parts) &&
      (body.answerId !== last.id ||
        body.answerVersion !== answerVersion(last.parts));
    if (unseen || (continues && !(answered && canContinue(last)))) {
      throw new ApiException(409, { code: 'CONVERSATION_CHANGED' });
    }
    if (!answered) return {};
    if (continues) return { answerId: last.id, resume: keptParts(last.parts) };
    if (hasWrites(last.parts)) {
      throw new ApiException(409, { code: 'ANSWER_HAS_WRITES' });
    }
    return { replaceId: last.id };
  }

  /**
   * What the model is given. `without` is the answer being written again or gone on
   * with; `sent`: this turn sends a message.
   */
  async gather(
    userId: string,
    conversationId: string,
    limits: ContextLimits,
    opts: { without?: string; sent: boolean } & GivenTools,
  ): Promise<Pick<ModelCall, 'messages' | 'instructions' | 'tools'>> {
    const { without, sent, apps, web, office } = opts;
    return {
      messages: await this.messagesFor(conversationId, limits, without),
      instructions: await this.instructionsFor(
        userId,
        conversationId,
        sent,
        apps?.names,
        web !== undefined,
        office !== undefined,
      ),
      ...((apps || web || office) && {
        tools: { ...apps?.tools, ...web, ...office },
      }),
    };
  }

  /** The stored messages as a model gets them, without the answer `without`. */
  private async messagesFor(
    conversationId: string,
    limits: ContextLimits,
    without: string | undefined,
  ): Promise<ModelMessage[]> {
    const stored = await this.conversations.loadContext(conversationId);
    // At least the question was there: the conversation was just deleted.
    if (stored.length === 0) throw new ApiException(404, { code: 'NOT_FOUND' });
    const history = withPageEdits(
      stored.filter((m) => m.id !== without),
      await this.pageEdits.list(conversationId),
    );
    const context = buildContext(
      await this.attachments.withTexts(history, conversationId),
      limits.contextChars,
      limits.referenceChars ?? REFERENCE_CHARS_DEFAULT,
    );
    if (context.length === 0) {
      throw new ApiException(400, { code: 'VALIDATION_FAILED' });
    }
    return convertToModelMessages(
      await this.attachments.withImages(context, limits.images === true),
      {
        convertDataPart: (part) => ({
          type: 'text',
          text: fileText(part as FilePart),
        }),
      },
    );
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
    web: boolean,
    office: boolean,
  ): Promise<string | undefined> {
    const ref = await this.conversations.projectOf(conversationId);
    const project = ref && (await this.projects.loadForPrompt(ref.id));
    // The conversation, or its project, was deleted since the message was stored.
    if (ref === undefined || (ref && !project)) {
      throw new ApiException(404, { code: 'NOT_FOUND' });
    }
    if (ref && sent) await this.projects.touch(ref.id);
    return buildSystemPrompt({
      pages: true,
      accountInstructions:
        project?.useAccountInstructions === false
          ? undefined
          : await this.users.getInstructions(userId),
      project: project ?? undefined,
      skill: await this.conversations.lastUserSkill(conversationId),
      apps,
      web: web ? { today: today() } : undefined,
      office,
    });
  }

  /**
   * The copy to store with a new message that calls a skill, the user's own or
   * `<package>:<name>` of an installed app. A retry of a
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
    const skill = skillId.includes(':')
      ? await this.plugins.skillFor(userId, skillId)
      : await this.skills.findOwned(userId, skillId);
    if (skill) return { name: skill.name, instructions: skill.instructions };
    // Ownership first: findMessage alone would tell whether an id exists in
    // someone else's conversation.
    const stored =
      (await this.conversations.findOwned(userId, conversationId)) &&
      (await this.conversations.findMessage(conversationId, messageId));
    if (stored) return undefined;
    throw skillNotFound();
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
   * is deleted unless the client knows all of it (invariant 19), an answer with
   * tools in its present version.
   */
  private async replaceUserTurn(
    conversationId: string,
    turn: NewUserMessage,
    targetId: string,
    {
      removes,
      versions,
      keepSkill,
    }: {
      removes: string[];
      versions: Record<string, string>;
      keepSkill: boolean;
    },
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
        versions,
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

  /**
   * Idempotent by message id (NFR-REL-02). Storing it declines what still waits: the
   * user goes on without deciding.
   */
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
}
