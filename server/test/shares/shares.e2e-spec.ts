import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getStorageToken } from '@nestjs/throttler';
import type { ThrottlerStorageService } from '@nestjs/throttler';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { SharedContent, ShareInfo } from '@ai-chatbot/shared';
import { SHARE_MESSAGES_MAX } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { AttachmentsService } from '../../src/modules/attachments/attachments.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';
import { createTestApp } from '../utils/test-app.js';

const CONV = '11111111-1111-4111-8111-111111111111';
const PAGE =
  '<!doctype html><html><head><title>Lịch</title></head><body>1</body></html>';
const NEWER = PAGE.replace('>1<', '>2<').replace('Lịch', 'Lịch mới');
const KEY = 'html:lịch';
type Chat = Extract<SharedContent, { kind: 'chat' }>;

describe.skipIf(!process.env.DATABASE_URL_TEST)('shares (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let svc: ConversationsService;
  let owner: string;
  let stranger: string;
  let userId: string;
  let fileId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    svc = app.get(ConversationsService);
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDb(prisma);
    app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
    owner = await registerUser(app, 'a@example.com');
    stranger = await registerUser(app, 'b@example.com');
    ({ id: userId } = await prisma.user.findUniqueOrThrow({
      where: { email: 'a@example.com' },
    }));
    await prisma.conversation.create({
      data: {
        id: CONV,
        userId,
        title: 'Kế hoạch',
        lastMessageAt: new Date(),
      },
    });
    ({ id: fileId } = await app
      .get(AttachmentsService)
      .create(userId, 'luong.txt', Buffer.from('bí mật lương')));
    await svc.saveUserMessage(CONV, {
      id: 'u1',
      text: 'Làm lịch',
      skill: { name: 'viet-gon', instructions: 'CHỈ DẪN RIÊNG' },
    });
    await prisma.attachment.update({
      where: { id: fileId },
      data: { conversationId: CONV, messageId: 'u1' },
    });
    await svc.putAssistant(CONV, {
      id: 'a1',
      text: 'Đây',
      parts: [
        { type: 'step-start' },
        {
          type: 'dynamic-tool',
          toolName: 'read_mail',
          toolCallId: 'c1',
          state: 'output-available',
          input: { q: 'THAM SỐ RIÊNG' },
          output: 'THƯ RIÊNG',
        },
        { type: 'text', text: `Đây\n\n\`\`\`html\n${PAGE}\n\`\`\`` },
      ],
      modelId: 'old:model',
      status: 'complete',
    });
  });

  const server = () => request(app.getHttpServer());
  const share = (body: object = { files: false }, cookie = owner) =>
    server()
      .post(`/api/conversations/${CONV}/shares`)
      .set('Cookie', cookie)
      .send(body);
  const make = async (body?: object) =>
    (await share(body).expect(200)).body as ShareInfo;
  /** As a visitor: no cookie. */
  const open = (token: string) => server().get(`/api/shared/${token}`);
  const chat = async (token: string) =>
    (await open(token).expect(200)).body as Chat;

  it('shows a visitor the texts and nothing the AI read or was told', async () => {
    const { token } = await make();
    const res = await open(token).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      kind: 'chat',
      title: 'Kế hoạch',
      sharedAt: expect.any(String),
      cut: false,
      edits: [],
      messages: [
        { id: 'u1', role: 'user', text: 'Làm lịch', files: [], hidden: 1 },
        {
          id: 'a1',
          role: 'assistant',
          text: `Đây\n\n\`\`\`html\n${PAGE}\n\`\`\``,
          model: 'old:model',
          provider: null,
          unfinished: false,
        },
      ],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/RIÊNG|luong|example\.com/);
    expect(token).toHaveLength(43);
  });

  it('keeps showing what there was until it is shared again', async () => {
    const first = await make();
    await svc.saveUserMessage(CONV, { id: 'u2', text: 'Riêng tư' });
    await prisma.conversation.update({
      where: { id: CONV },
      data: { title: 'Tên mới' },
    });
    const before = await chat(first.token);
    expect(before.title).toBe('Kế hoạch');
    expect(before.messages.map((m) => m.id)).toEqual(['u1', 'a1']);

    const again = await make({ files: false, renew: first.id });
    expect(again).toMatchObject({ id: first.id, token: first.token });
    expect((await chat(first.token)).messages.at(-1)?.id).toBe('u2');
  });

  it('gives files only through a link made with files', async () => {
    const { token } = await make();
    const path = (t: string) => `/api/shared/${t}/files/${fileId}`;
    await server().get(path(token)).expect(404);

    await make({ files: true });
    const content = await chat(token);
    expect(content.messages[0]).toMatchObject({
      hidden: 0,
      files: [{ id: fileId, name: 'luong.txt' }],
    });
    const file = await server().get(path(token)).expect(200);
    expect(file.text).toBe('bí mật lương');
    expect(file.headers['content-disposition']).toBe('attachment');

    // A file sent later is not one of the link.
    const later = await app
      .get(AttachmentsService)
      .create(userId, 'sau.txt', Buffer.from('sau'));
    await prisma.attachment.update({
      where: { id: later.id },
      data: { conversationId: CONV, messageId: 'u1' },
    });
    await server().get(`/api/shared/${token}/files/${later.id}`).expect(404);

    // Shared again without files: gone at once.
    await make();
    await server().get(path(token)).expect(404);
  });

  it('has a link of its own for a page, for the version that was shared', async () => {
    const whole = await make();
    const page = await make({ files: true, page: { key: KEY, code: PAGE } });
    expect(page).toMatchObject({ pageKey: KEY, title: 'Lịch', files: false });
    expect(page.token).not.toBe(whole.token);
    await server()
      .post(`/api/conversations/${CONV}/page-edits`)
      .set('Cookie', owner)
      .send({ messageId: 'a1', after: 'a1', key: KEY, code: NEWER })
      .expect(201);
    expect((await open(page.token).expect(200)).body).toEqual({
      kind: 'page',
      title: 'Lịch',
      sharedAt: expect.any(String),
      page: { kind: 'html', code: PAGE },
    });
    // The first version still goes by its own title, whatever came later.
    expect(
      (await make({ files: false, page: { key: KEY, code: PAGE } })).title,
    ).toBe('Lịch');
    // A browser that has only the end of the chat knows the page by its later name.
    await make({ files: false, page: { key: 'html:lịch mới', code: NEWER } });
    await make({ files: false, page: { key: KEY, code: NEWER } });
    expect((await open(page.token)).body.page.code).toBe(NEWER);
    // The chat's own link did not follow.
    expect((await chat(whole.token)).edits).toEqual([]);
    await share({ files: false, page: { key: KEY, code: 'other' } }).expect(
      404,
    );
  });

  it('is off for good once it is turned off, and when the chat is deleted', async () => {
    const first = await make();
    await server()
      .delete(`/api/shares/${first.id}`)
      .set('Cookie', stranger)
      .expect(404);
    await open(first.token).expect(200);
    await server()
      .delete(`/api/shares/${first.id}`)
      .set('Cookie', owner)
      .expect(204);
    await open(first.token).expect(404);

    // Another tab that still shows it must not switch it on again.
    await share({ files: false, renew: first.id }).expect(404);
    expect(await prisma.share.count()).toBe(0);

    const second = await make();
    expect(second.token).not.toBe(first.token);
    await svc.remove(userId, CONV);
    await open(second.token).expect(404);
  });

  it('lists the links of the account only to it', async () => {
    const { id } = await make();
    const ids = async (path: string, cookie: string) =>
      (
        await server().get(path).set('Cookie', cookie).expect(200)
      ).body.items.map((s: ShareInfo) => s.id);
    for (const path of ['/api/shares', `/api/conversations/${CONV}/shares`]) {
      expect(await ids(path, owner)).toEqual([id]);
      expect(await ids(path, stranger)).toEqual([]);
      await server().get(path).expect(401);
    }
  });

  it("refuses what is not the user's, and nonsense", async () => {
    await share({ files: false }, stranger).expect(404);
    await share({}).expect(400);
    await share({ files: false, page: { key: KEY } }).expect(400);
    await open('x').expect(404);
    await open('A'.repeat(43)).expect(404);
  });

  it('leaves out answers that do not count, and older messages of a long chat', async () => {
    const pair = '22222222-2222-4222-8222-222222222222';
    const answer = (id: string, picked: boolean | null) => ({
      id,
      conversationId: CONV,
      role: 'assistant' as const,
      parts: [{ type: 'text', text: id }],
      compareId: pair,
      picked,
    });
    await prisma.message.createMany({
      data: [answer('p1', true), answer('p2', false)],
    });
    const { token } = await make();
    expect((await chat(token)).messages.map((m) => m.id)).toEqual([
      'u1',
      'a1',
      'p1',
    ]);

    await prisma.message.createMany({
      data: Array.from({ length: SHARE_MESSAGES_MAX }, (_, i) => ({
        id: `m${i}`,
        conversationId: CONV,
        role: 'user' as const,
        parts: [{ type: 'text', text: String(i) }],
      })),
    });
    await make();
    const long = await chat(token);
    expect(long.cut).toBe(true);
    expect(long.messages).toHaveLength(SHARE_MESSAGES_MAX);
    expect(long.messages[0]!.id).toBe('m0');
  });
});
