import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createTestApp } from '../../../test/utils/test-app.js';
import { resetDb } from '../../../test/utils/db.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { AnswerPart } from '../chat/answer-parts.js';
import { UsersService } from '../users/users.service.js';
import { ConversationsService } from './conversations.service.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping conversations suite');
}

const CONV = '11111111-1111-4111-8111-111111111111';
const PAGE = { limit: 30 };

describe.skipIf(!hasDb)('ConversationsService (DB)', () => {
  let app: INestApplication;
  let svc: ConversationsService;
  let prisma: PrismaService;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    app = await createTestApp();
    svc = app.get(ConversationsService);
    prisma = app.get(PrismaService);
  });

  /** Fixture: an empty conversation (production always creates it with its first message). */
  const make = (userId: string, id: string, title = 't') =>
    prisma.conversation.create({
      data: { id, userId, title, lastMessageAt: new Date() },
    });

  beforeEach(async () => {
    await resetDb(prisma);
    const users = app.get(UsersService);
    userA = (await users.create('a@example.com', 'matkhau2026')).id;
    userB = (await users.create('b@example.com', 'matkhau2026')).id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('findOwned: owner sees it, another user does not', async () => {
    await make(userA, CONV, 'Xin chao');
    expect(await svc.findOwned(userA, CONV)).toMatchObject({
      id: CONV,
      title: 'Xin chao',
    });
    expect(await svc.findOwned(userB, CONV)).toBeNull();
  });

  it('loadPage returns null for another user and for an unknown id', async () => {
    await make(userA, CONV);
    expect(await svc.loadPage(userB, CONV, PAGE)).toBeNull();
    expect(
      await svc.loadPage(userA, '22222222-2222-4222-8222-222222222222', PAGE),
    ).toBeNull();
  });

  it('loadPage returns messages ascending with assistant metadata and no seq', async () => {
    await make(userA, CONV);
    await svc.saveUserMessage(CONV, { id: 'u1', text: 'hello' });
    await svc.putAssistant(CONV, {
      id: 'a1',
      text: 'hi',
      modelId: 'gemini-x',
      status: 'stopped',
    });
    await svc.saveUserMessage(CONV, { id: 'u2', text: 'again' });
    await svc.putAssistant(CONV, {
      id: 'a2',
      text: '',
      modelId: 'gemini-x',
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
    const loaded = await svc.loadPage(userA, CONV, PAGE);
    expect(loaded!.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2']);
    expect(loaded!.messages[0]).toEqual({
      id: 'u1',
      role: 'user',
      parts: [{ type: 'text', text: 'hello' }],
    });
    expect(loaded!.messages[1]!.metadata).toEqual({
      modelId: 'gemini-x',
      status: 'stopped',
    });
    expect(loaded!.messages[3]!.metadata).toEqual({
      modelId: 'gemini-x',
      status: 'error',
      errorCode: 'PROVIDER_TIMEOUT',
    });
    expect(() => JSON.stringify(loaded)).not.toThrow();
    expect(JSON.stringify(loaded)).not.toContain('seq');
  });

  it('loadContext returns the 500 newest of 510 messages, ascending', async () => {
    await make(userA, CONV);
    await prisma.message.createMany({
      data: Array.from({ length: 510 }, (_, i) => ({
        id: `m${i}`,
        conversationId: CONV,
        role: 'user' as const,
        parts: [{ type: 'text', text: `t${i}` }],
      })),
    });
    const context = await svc.loadContext(CONV);
    expect(context).toHaveLength(500);
    expect(context[0]!.id).toBe('m10');
    expect(context[499]!.id).toBe('m509');
  });

  it('putAssistant with an answer to replace leaves exactly one assistant at the end', async () => {
    await make(userA, CONV);
    await svc.saveUserMessage(CONV, { id: 'u1', text: 'q' });
    await svc.putAssistant(CONV, {
      id: 'a1',
      text: 'old',
      modelId: 'm1',
      status: 'complete',
    });
    await svc.putAssistant(
      CONV,
      {
        id: 'a2',
        text: 'new',
        modelId: 'm2',
        status: 'complete',
      },
      'a1',
    );
    const loaded = await svc.loadPage(userA, CONV, PAGE);
    expect(loaded!.messages.map((m) => m.id)).toEqual(['u1', 'a2']);
    expect(await svc.findMessage(CONV, 'a1')).toBeNull();
  });

  it('the same message id may live in two conversations; findMessage is scoped', async () => {
    const other = '33333333-3333-4333-8333-333333333333';
    await make(userA, CONV);
    await make(userB, other);
    await svc.saveUserMessage(CONV, { id: 'same', text: 'a' });
    expect(await svc.findMessage(other, 'same')).toBeNull();
    await svc.saveUserMessage(other, { id: 'same', text: 'b' });
    expect(await svc.findMessage(other, 'same')).not.toBeNull();
    expect(await prisma.message.count({ where: { id: 'same' } })).toBe(2);
  });

  it('createWithFirstMessage is all or nothing', async () => {
    await svc.createWithFirstMessage(userA, CONV, 't', {
      id: 'u1',
      text: 'ok',
    });
    expect(await svc.findMessage(CONV, 'u1')).not.toBeNull();

    const other = '44444444-4444-4444-8444-444444444444';
    // Called directly (the API strips NUL first): jsonb rejects \u0000, so the
    // message insert fails after the conversation insert and must roll it back.
    await expect(
      svc.createWithFirstMessage(userA, other, 't', {
        id: 'u2',
        text: 'a\u0000b',
      }),
    ).rejects.toBeDefined();
    expect(await svc.findOwned(userA, other)).toBeNull();
  });

  it('saving updates lastMessageAt', async () => {
    await make(userA, CONV);
    const old = new Date('2020-01-01T00:00:00Z');
    await prisma.conversation.update({
      where: { id: CONV },
      data: { lastMessageAt: old },
    });
    await svc.saveUserMessage(CONV, { id: 'u1', text: 'q' });
    const afterUser = (await svc.findOwned(userA, CONV))!.lastMessageAt;
    expect(afterUser.getTime()).toBeGreaterThan(old.getTime());

    await prisma.conversation.update({
      where: { id: CONV },
      data: { lastMessageAt: old },
    });
    await svc.putAssistant(CONV, {
      id: 'a1',
      text: 'x',
      modelId: 'm',
      status: 'complete',
    });
    expect(
      (await svc.findOwned(userA, CONV))!.lastMessageAt.getTime(),
    ).toBeGreaterThan(old.getTime());
  });

  it('findMessage, hasAssistantAfter and lastMessage', async () => {
    await make(userA, CONV);
    expect(await svc.lastMessage(CONV)).toBeNull();
    await svc.saveUserMessage(CONV, { id: 'u1', text: 'q' });
    const u1 = (await svc.findMessage(CONV, 'u1'))!;
    expect(u1.conversationId).toBe(CONV);
    expect(typeof u1.seq).toBe('bigint');
    expect(await svc.hasAssistantAfter(CONV, u1.seq)).toBe(false);
    expect(await svc.lastMessage(CONV)).toEqual({
      id: 'u1',
      role: 'user',
      status: 'complete',
      modelId: null,
      parts: [{ type: 'text', text: 'q' }],
    });
    await svc.putAssistant(CONV, {
      id: 'a1',
      text: 'x',
      modelId: 'm',
      status: 'stopped',
    });
    expect(await svc.hasAssistantAfter(CONV, u1.seq)).toBe(true);
    expect(await svc.lastMessage(CONV)).toEqual({
      id: 'a1',
      role: 'assistant',
      status: 'stopped',
      modelId: 'm',
      parts: [{ type: 'text', text: 'x' }],
    });
    expect(await svc.findMessage(CONV, 'nope')).toBeNull();
  });

  describe('an answer that waits', () => {
    const call = (id: string, over: Record<string, unknown> = {}) =>
      ({
        type: 'dynamic-tool',
        toolName: 'send',
        toolCallId: id,
        toolMetadata: { access: 'write', outcome: 'waiting' },
        state: 'input-available',
        input: { to: 'b' },
        ...over,
      }) as AnswerPart;
    const read = call('c0', {
      toolMetadata: { access: 'read' },
      state: 'output-available',
      output: 'found',
    });
    const unknown = call('c1', {
      toolMetadata: { access: 'write', outcome: 'unknown' },
      state: 'output-error',
      errorText: 'cut off',
    });
    const words = (text: string): AnswerPart => ({ type: 'text', text });
    const waiting = {
      id: 'a1',
      text: 'Để gửi',
      parts: [words('Để gửi'), read, call('c1')],
      modelId: 'm',
      status: 'waiting' as const,
    };
    const rowOf = (id = 'a1') =>
      prisma.message.findUnique({
        where: { conversationId_id: { conversationId: CONV, id } },
      });

    beforeEach(async () => {
      await make(userA, CONV);
      await svc.saveUserMessage(CONV, { id: 'u1', text: 'q' });
    });

    it('putAssistant inserts, then updates in place', async () => {
      await svc.putAssistant(CONV, {
        ...waiting,
        status: 'error',
        errorCode: 'PROVIDER_TIMEOUT',
      });
      const first = (await rowOf())!;
      expect(first).toMatchObject({
        status: 'error',
        errorCode: 'PROVIDER_TIMEOUT',
        searchText: 'de gui',
        parts: waiting.parts,
      });
      const old = new Date('2020-01-01T00:00:00Z');
      await prisma.conversation.update({
        where: { id: CONV },
        data: { lastMessageAt: old },
      });
      const parts = [...waiting.parts.slice(0, 2), unknown, words('Đã xong')];
      await svc.putAssistant(CONV, {
        ...waiting,
        text: 'Đã xong',
        parts,
        modelId: 'm2',
        status: 'complete',
      });
      expect(await rowOf()).toMatchObject({
        seq: first.seq,
        status: 'complete',
        errorCode: null,
        modelId: 'm2',
        searchText: 'da xong',
        parts,
      });
      expect(await prisma.message.count()).toBe(2);
      const { lastMessageAt } = (await svc.findOwned(userA, CONV))!;
      expect(lastMessageAt.getTime()).toBeGreaterThan(old.getTime());
    });

    it('putAssistant takes the replaced answer and its pair away', async () => {
      const compareId = '55555555-5555-4555-8555-555555555555';
      const side = (id: string) => ({
        id,
        text: id,
        modelId: 'm',
        status: 'complete' as const,
      });
      await svc.savePair(CONV, compareId, [side('p1'), side('p2')]);
      await svc.pickAnswer(userA, CONV, compareId, 'p2');
      await svc.putAssistant(CONV, waiting, 'p2');
      // The same swap again: the end of an answer whose write replaced it.
      await svc.putAssistant(CONV, { ...waiting, status: 'complete' }, 'p2');
      const { messages } = (await svc.loadPage(userA, CONV, PAGE))!;
      expect(messages.map((m) => m.id)).toEqual(['u1', 'a1']);
    });

    it('putAssistant keeps the replaced answer when storing fails', async () => {
      await svc.putAssistant(CONV, { ...waiting, id: 'a0' });
      await expect(
        svc.putAssistant(
          CONV,
          { ...waiting, parts: [words('a\u0000b'), read] },
          'a0',
        ),
      ).rejects.toBeDefined();
      expect(await rowOf('a0')).not.toBeNull();
      expect(await rowOf()).toBeNull();
    });

    it('claimWaiting lets exactly one of five callers win', async () => {
      await svc.putAssistant(CONV, waiting);
      const parts = [waiting.parts[0]!, read, unknown];
      const won = await Promise.all(
        Array.from({ length: 5 }, () => svc.claimWaiting(CONV, 'a1', parts)),
      );
      expect(won.filter(Boolean)).toHaveLength(1);
      expect(await rowOf()).toMatchObject({
        status: 'stopped',
        parts,
        searchText: 'de gui',
      });
      expect(await svc.claimWaiting(CONV, 'a1', waiting.parts)).toBe(false);
      expect(await rowOf()).toMatchObject({ parts });
    });

    it('claimWaiting refuses an answer that is gone or in another chat', async () => {
      const other = '33333333-3333-4333-8333-333333333333';
      await make(userB, other);
      await svc.putAssistant(CONV, waiting);
      expect(await svc.claimWaiting(CONV, 'nope', [])).toBe(false);
      expect(await svc.claimWaiting(other, 'a1', [])).toBe(false);
      expect(await rowOf()).toMatchObject({ status: 'waiting' });
    });

    it('a new message declines the open calls only', async () => {
      await svc.putAssistant(CONV, waiting);
      await svc.saveUserMessage(CONV, { id: 'u2', text: 'q' });
      expect(await rowOf()).toMatchObject({
        status: 'complete',
        searchText: 'de gui',
        parts: [
          waiting.parts[0],
          read,
          {
            toolCallId: 'c1',
            input: { to: 'b' },
            state: 'output-error',
            errorText: 'The user declined this call, so nothing was done.',
            toolMetadata: { access: 'write', outcome: 'denied' },
          },
        ],
      });
      expect(await svc.claimWaiting(CONV, 'a1', [])).toBe(false);
    });

    it('a new message leaves an answer that does not wait', async () => {
      await svc.putAssistant(CONV, { ...waiting, status: 'stopped' });
      await svc.saveUserMessage(CONV, { id: 'u2', text: 'q' });
      expect(await rowOf()).toMatchObject({
        status: 'stopped',
        parts: waiting.parts,
      });
    });

    it('a message that cannot be stored declines nothing', async () => {
      await svc.putAssistant(CONV, waiting);
      await expect(
        svc.saveUserMessage(CONV, { id: 'u1', text: 'again' }),
      ).rejects.toMatchObject({ code: 'P2002' });
      expect(await rowOf()).toMatchObject({
        status: 'waiting',
        parts: waiting.parts,
      });
    });

    it.each(['waiting', 'stopped', 'error', 'complete'] as const)(
      'hasUnseenAfter counts a %s answer with tools',
      async (status) => {
        const { seq } = (await svc.findMessage(CONV, 'u1'))!;
        await svc.putAssistant(CONV, { ...waiting, status });
        expect(await svc.hasUnseenAfter(CONV, seq, [])).toBe(true);
        const unseen = (versions?: Record<string, string>) =>
          svc.hasUnseenAfter(CONV, seq, ['a1'], versions);
        expect(await unseen()).toBe(true);
        expect(await unseen({ a1: '1?' })).toBe(true);
        expect(await unseen({ a1: '2' })).toBe(true);
        expect(await unseen({ a1: '2?' })).toBe(false);
      },
    );

    it('hasUnseenAfter still forgives a lost answer without tools', async () => {
      const { seq } = (await svc.findMessage(CONV, 'u1'))!;
      await svc.putAssistant(CONV, {
        id: 'a1',
        text: 'half',
        modelId: 'm',
        status: 'stopped',
      });
      expect(await svc.hasUnseenAfter(CONV, seq, [])).toBe(false);
    });
  });
});
