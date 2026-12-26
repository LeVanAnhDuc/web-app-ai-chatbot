import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { ownPrompt } from '../utils/prompt.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const MODEL = 'gemini-flash-lite';

function okModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start' as const, id: 't1' },
          { type: 'text-delta' as const, id: 't1', delta: 'ok' },
          { type: 'text-end' as const, id: 't1' },
          {
            type: 'finish' as const,
            finishReason: { unified: 'stop' as const, raw: undefined },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 1, text: 1, reasoning: undefined },
            },
          },
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });
}

function failingModel() {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw new APICallError({
        message: 'no',
        url: 'https://provider.example/v1',
        requestBodyValues: {},
        statusCode: 429,
      });
    },
  });
}

describe.skipIf(!hasDb)('POST /api/chat with instructions and skills', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let conv: string;
  let model: MockLanguageModelV4;

  const server = () => app.getHttpServer();
  const useModel = (m: MockLanguageModelV4) => {
    model = m;
    app.get(ModelCatalog).overrideForTests({ [MODEL]: m });
  };
  const userMessage = (text: string, id: string = randomUUID()) => ({
    id,
    role: 'user' as const,
    parts: [{ type: 'text' as const, text }],
  });
  const send = (over: Record<string, unknown> = {}, cookie = cookieA) =>
    request(server())
      .post('/api/chat')
      .set('Cookie', cookie)
      .send({
        conversationId: conv,
        isNew: true,
        modelId: MODEL,
        trigger: 'submit-message',
        message: userMessage('Xin chào'),
        ...over,
      });
  const regenerate = () =>
    send({
      isNew: false,
      trigger: 'regenerate-message',
      message: undefined,
    });
  const makeSkill = async (cookie = cookieA, name = 'dich') =>
    (
      await request(server())
        .post('/api/skills')
        .set('Cookie', cookie)
        .send({ name, description: 'd', instructions: 'SKILL-V1' })
        .expect(201)
    ).body.skill.id as string;
  const instruct = (instructions: string) =>
    request(server())
      .put('/api/settings/instructions')
      .set('Cookie', cookieA)
      .send({ instructions })
      .expect(200);

  /** The system prompt of the last model call; undefined when there was none. */
  const system = (): string | undefined => {
    const prompt = ownPrompt(model.doStreamCalls.at(-1)!.prompt);
    const found = prompt.filter((m) => m.role === 'system');
    expect(found.length).toBeLessThanOrEqual(1);
    return found[0]?.content as string | undefined;
  };

  beforeAll(async () => {
    app = await createTestApp({ GEMINI_API_KEY: 'fake-gemini-key-for-tests' });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'cs-a@example.com');
    cookieB = await registerUser(app, 'cs-b@example.com');
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.skill.deleteMany();
    await prisma.user.updateMany({ data: { instructions: '' } });
    conv = randomUUID();
    useModel(okModel());
  });
  afterAll(async () => {
    await app.close();
  });

  it('sends no system prompt when nothing is set, also for blank instructions', async () => {
    await send().expect(200);
    expect(system()).toBeUndefined();
    await instruct(' \n \n');
    await send({ isNew: false }).expect(200);
    expect(system()).toBeUndefined();
  });

  it('applies changed instructions from the very next turn', async () => {
    await instruct('RULE-ONE');
    await send().expect(200);
    expect(system()).toContain('RULE-ONE');
    await instruct('RULE-TWO');
    await send({ isNew: false }).expect(200);
    expect(system()).toContain('RULE-TWO');
    expect(system()).not.toContain('RULE-ONE');
  });

  it("never applies another user's instructions", async () => {
    await instruct('RULE-OF-A');
    await send({}, cookieB).expect(200);
    expect(system()).toBeUndefined();
  });

  it('applies a skill to its own message only', async () => {
    const skillId = await makeSkill();
    await send({ skillId }).expect(200);
    expect(system()).toContain('SKILL-V1');
    await send({ isNew: false }).expect(200);
    expect(system()).toBeUndefined();
  });

  it('works in an existing conversation too, after the account instructions', async () => {
    await instruct('RULE');
    await send().expect(200);
    await send({ isNew: false, skillId: await makeSkill() }).expect(200);
    const prompt = system()!;
    expect(prompt.indexOf('RULE')).toBeGreaterThan(-1);
    expect(prompt.indexOf('SKILL-V1')).toBeGreaterThan(prompt.indexOf('RULE'));
  });

  it.each(['edited', 'deleted'])(
    'regenerate uses the copy after the skill was %s',
    async (what) => {
      const skillId = await makeSkill();
      await send({ skillId }).expect(200);
      const call = request(server());
      if (what === 'edited') {
        await call
          .patch(`/api/skills/${skillId}`)
          .set('Cookie', cookieA)
          .send({ instructions: 'SKILL-V2', name: 'khac' })
          .expect(200);
      } else {
        await call
          .delete(`/api/skills/${skillId}`)
          .set('Cookie', cookieA)
          .expect(204);
      }
      await regenerate().expect(200);
      expect(system()).toContain('SKILL-V1');
      expect(system()).not.toContain('SKILL-V2');
      expect(system()).toContain('/dich');
    },
  );

  it('retrying a stored, unanswered message keeps its copy, even when the skill is gone', async () => {
    const skillId = await makeSkill();
    const message = userMessage('dịch đi');
    // Stored but never answered, as after a hang-up.
    await send({ skillId, message }).expect(200);
    await prisma.message.deleteMany({ where: { role: 'assistant' } });
    await prisma.skill.deleteMany();
    await send({ isNew: false, skillId, message }).expect(200);
    expect(system()).toContain('SKILL-V1');
    // The client may also retry without naming the skill again.
    await prisma.message.deleteMany({ where: { role: 'assistant' } });
    await send({ isNew: false, message }).expect(200);
    expect(system()).toContain('SKILL-V1');
  });

  describe('editing a message that used a skill', () => {
    /** u1 (with the skill) and its answer; returns the ids the client would list. */
    const start = async () => {
      const skillId = await makeSkill();
      await send({ skillId, message: userMessage('dịch đi', 'u1') }).expect(
        200,
      );
      const { id } = await prisma.message.findFirstOrThrow({
        where: { conversationId: conv, role: 'assistant' },
      });
      return [id];
    };
    const edit = (removes: string[], over: Record<string, unknown> = {}) =>
      send({
        isNew: false,
        message: userMessage('Dịch LẠI đi', 'n1'),
        replaceFrom: 'u1',
        removes,
        ...over,
      });
    const stored = () =>
      prisma.message.findFirstOrThrow({
        where: { conversationId: conv, role: 'user' },
      });

    it('keeps the copy although the skill is gone, and searches the typed text only', async () => {
      const removes = await start();
      await prisma.skill.deleteMany();
      await edit(removes, { keepSkill: true }).expect(200);
      expect(await stored()).toMatchObject({
        id: 'n1',
        skillName: 'dich',
        skillInstructions: 'SKILL-V1',
        searchText: 'dich lai di',
      });
      expect(system()).toContain('SKILL-V1');
    });

    it('a retry that no longer finds the edited message keeps the copy too', async () => {
      const removes = await start();
      await edit(removes, { keepSkill: true }).expect(200);
      await prisma.message.deleteMany({ where: { role: 'assistant' } });
      await edit(removes, { keepSkill: true }).expect(200);
      expect(system()).toContain('SKILL-V1');
    });

    it('drops the skill unless it is asked to stay', async () => {
      const removes = await start();
      await edit(removes).expect(200);
      expect(await stored()).toMatchObject({
        id: 'n1',
        skillName: null,
        skillInstructions: null,
      });
      expect(system()).toBeUndefined();
    });

    it('400 when keepSkill is not a boolean, and nothing changes', async () => {
      const removes = await start();
      await edit(removes, { keepSkill: 'yes' }).expect(400);
      expect(await stored()).toMatchObject({ id: 'u1', skillName: 'dich' });
    });
  });

  it('a failed skill turn does not leak its skill into the next plain one', async () => {
    useModel(failingModel());
    await send({ skillId: await makeSkill() }).expect(200);
    useModel(okModel());
    await send({ isNew: false }).expect(200);
    expect(system()).toBeUndefined();
  });

  it.each(['unknown', 'foreign', 'malformed', 'null'])(
    '400 SKILL_NOT_FOUND for an %s skill id, and nothing is stored',
    async (kind) => {
      const skillId =
        kind === 'foreign'
          ? await makeSkill(cookieB)
          : kind === 'unknown'
            ? randomUUID()
            : kind === 'null'
              ? null
              : 'nope';
      const isNew = await send({ skillId });
      expect(isNew.status).toBe(400);
      expect(isNew.body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { skillId: 'SKILL_NOT_FOUND' },
      });
      expect(await prisma.conversation.count()).toBe(0);

      await send().expect(200);
      const before = await prisma.message.count();
      await send({ isNew: false, skillId }).expect(400);
      expect(await prisma.message.count()).toBe(before);
      expect(model.doStreamCalls).toHaveLength(1);
    },
  );

  it("does not tell whether a message exists in another user's conversation", async () => {
    const message = userMessage('của A');
    await send({ message }).expect(200);
    const over = { isNew: false, skillId: randomUUID() };
    const known = await send({ ...over, message }, cookieB);
    const unknown = await send(over, cookieB);
    expect(known.status).toBe(unknown.status);
    expect(known.body).toEqual(unknown.body);
  });

  it('returns skillName on the user message and never the instructions', async () => {
    const skillId = await makeSkill();
    const sent = await send({ skillId }).expect(200);
    await send({ isNew: false }).expect(200);
    const read = await request(server())
      .get(`/api/conversations/${conv}`)
      .set('Cookie', cookieA)
      .expect(200);
    const users = (read.body.messages as Record<string, unknown>[]).filter(
      (m) => m.role === 'user',
    );
    expect(users[0]!.metadata).toEqual({ skillName: 'dich' });
    expect(users[1]).not.toHaveProperty('metadata');
    for (const body of [sent.text, read.text]) {
      expect(body).not.toContain('skillInstructions');
      expect(body).not.toContain('SKILL-V1');
    }
  });
});
