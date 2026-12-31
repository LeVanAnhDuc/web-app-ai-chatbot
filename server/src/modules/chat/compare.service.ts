import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { isPickable } from '@ai-chatbot/shared';
import type { CompareEvent } from '@ai-chatbot/shared';
import { REFERENCE_CHARS_DEFAULT } from '../ai/models.config.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { StoredAssistant } from '../conversations/conversations.service.js';
import { UsageService } from '../usage/usage.service.js';
import type { CallUsage, UsageEntry } from '../usage/usage.service.js';
import {
  CLIENT_STOP,
  hungUp,
  logStoreFailure,
  runAnswer,
} from './answer-stream.js';
import type { ModelCall } from './answer-stream.js';
import type { OpenTurn } from './answer.service.js';
import { ChatService, skillNotFound } from './chat.service.js';
import type { CompareRequestDto } from './dto/compare-request.dto.js';

type Pair<T> = [T, T];

/** One question, two models, one stream (ADR-0010). */
@Injectable()
export class CompareService {
  private readonly logger = new Logger('CompareService');

  constructor(
    private readonly chat: ChatService,
    private readonly conversations: ConversationsService,
    private readonly usage: UsageService,
  ) {}

  /** Same rules as `POST /chat`: JSON errors before the stream, events after. */
  async handle(
    userId: string,
    body: CompareRequestDto,
    res: Response,
  ): Promise<void> {
    const startedAt = new Date();
    const [a, b] = body.modelIds;
    const first = await this.chat.resolveModel(a, 'modelIds');
    const second = await this.chat.resolveModel(b, 'modelIds');
    // The skills of apps come with the apps, and a comparison has none (design 6).
    if (body.skillId?.includes(':')) throw skillNotFound();
    await this.chat.checkFiles(userId, body, [first.config, second.config]);
    // Before anything is stored (invariant 24).
    await this.usage.assertWithinQuota(userId, [a, b], startedAt);
    // Both answer the very same history, so the smaller budget counts.
    // Both are given the same.
    const configs = [first.config, second.config];
    const limits = {
      contextChars: Math.min(...configs.map((c) => c.contextChars)),
      images: configs.every((c) => c.images) || undefined,
      referenceChars: Math.min(
        ...configs.map((c) => c.referenceChars ?? REFERENCE_CHARS_DEFAULT),
      ),
    };
    await this.chat.runTurn(userId, body, limits, (turn) => {
      const { messages, instructions } = turn;
      const call = (
        modelId: string,
        { config, model }: typeof first,
      ): ModelCall => ({
        modelId,
        model,
        chatOnly: config.chatOnly,
        messages,
        instructions,
      });
      return this.answer(res, { ...turn, userId, startedAt }, [
        call(a, first),
        call(b, second),
      ]);
    });
  }

  /**
   * Streams both answers, stores and counts them before `done`, so a client that
   * saw `done` can pick at once. Without `done` it does not know what is stored.
   */
  private async answer(
    res: Response,
    turn: OpenTurn & Pick<UsageEntry, 'userId' | 'startedAt'>,
    calls: Pair<ModelCall>,
  ): Promise<void> {
    const aborts: Pair<AbortController> = [
      new AbortController(),
      new AbortController(),
    ];
    const ids: Pair<string> = [randomUUID(), randomUUID()];
    const compareId = randomUUID();
    let finished = false;
    const stop = () => {
      if (finished) return;
      for (const abort of aborts) abort.abort(CLIENT_STOP);
    };
    const send = (event: CompareEvent) => {
      if (!hungUp(res)) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    // The client may have hung up while the question was being stored.
    if (hungUp(res)) stop();
    res.on('close', stop);
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    send({
      type: 'start',
      compareId,
      sides: [
        { messageId: ids[0], modelId: calls[0].modelId },
        { messageId: ids[1], modelId: calls[1].modelId },
      ],
    });

    const usages: CallUsage[] = [];
    const run = async (side: 0 | 1): Promise<StoredAssistant> => {
      const { text, status, errorCode, usage } = await runAnswer(calls[side], {
        abort: aborts[side],
        timeouts: this.chat.timeouts,
        logger: this.logger,
        emit: (part) => {
          if (part.type === 'text-delta' && part.text.length > 0) {
            send({ type: 'delta', side, text: part.text });
          }
        },
      });
      usages[side] = usage;
      const failed = errorCode ? { errorCode } : {};
      send({ type: 'end', side, status, ...failed });
      const { modelId } = calls[side];
      return { id: ids[side], text, modelId, status, ...failed };
    };
    const pair = await Promise.all([run(0), run(1)]);

    const settled = await this.persist(turn.conversationId, compareId, pair);
    const { userId, startedAt } = turn;
    await Promise.all(
      calls.map(({ modelId }, side) =>
        this.usage.record({
          userId,
          modelId,
          startedAt,
          usage: usages[side]!,
        }),
      ),
    );
    finished = true;
    res.off('close', stop);
    turn.release();
    if (settled) send({ type: 'done' });
    res.end();
  }

  /**
   * Without an answer to pick there is nothing to store: the question then
   * counts as unanswered and can be asked again. False when storing failed.
   */
  private async persist(
    conversationId: string,
    compareId: string,
    pair: Pair<StoredAssistant>,
  ): Promise<boolean> {
    if (!pair.some(isPickable)) return true;
    try {
      await this.conversations.savePair(conversationId, compareId, pair);
      return true;
    } catch (err) {
      logStoreFailure(this.logger, conversationId, err);
      return false;
    }
  }
}
