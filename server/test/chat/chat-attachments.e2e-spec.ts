import { readFileSync } from 'node:fs';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { MockLanguageModelV4 } from 'ai/test';
import {
  ATTACHMENT_BYTES_MAX,
  ATTACHMENTS_BYTES_PER_USER,
  type AttachmentInfo,
  type StoredFilePage,
} from '@ai-chatbot/shared';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ModelCatalog } from '../../src/modules/ai/model-catalog.service.js';
import { MODELS } from '../../src/modules/ai/models.config.js';
import { FailedModels } from '../../src/modules/chat/failed-models.js';
import { error, finishWith, modelOf, say } from '../utils/answer-run.js';
import { resetDb } from '../utils/db.js';
import { PNG } from '../utils/images.js';
import { MEDIA_TYPES } from '../../src/modules/attachments/read-upload.js';
import { makePdf } from '../utils/pdf.js';
import { registerUser } from '../utils/register.js';
import { createTestApp } from '../utils/test-app.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);

const SEES = 'gemini-flash-lite';
const SEES_TOO = 'vaaya-deepseek-v4-1-flash';
const BLIND = 'nemotron-lightning';

describe.skipIf(!hasDb)('files in a chat (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mine: string;
  let other: string;
  let conv: string;
  let models: Record<string, MockLanguageModelV4>;

  const upload = (
    content: Buffer,
    { name = 'ảnh.png', cookie = mine, type = 'application/octet-stream' } = {},
  ) =>
    request(app.getHttpServer())
      .post('/api/attachments')
      .set('Cookie', cookie)
      .set('Content-Type', type)
      .set('X-File-Name', encodeURIComponent(name))
      .send(content);
  const added = async (content: Buffer, name?: string, cookie?: string) =>
    (await upload(content, { name, cookie }).expect(201))
      .body as AttachmentInfo;
  const body = (attachments?: string[], over: object = {}) => ({
    conversationId: conv,
    isNew: true,
    modelId: SEES,
    trigger: 'submit-message',
    message: {
      id: randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'Có gì ở đây?' }],
    },
    attachments,
    ...over,
  });
  const post = (payload: object, cookie = mine, path = '/api/chat') =>
    request(app.getHttpServer()).post(path).set('Cookie', cookie).send(payload);
  const content = (id: string, cookie = mine) =>
    request(app.getHttpServer())
      .get(`/api/attachments/${id}/content`)
      .set('Cookie', cookie);
  const text = (id: string, cookie = mine) =>
    request(app.getHttpServer())
      .get(`/api/attachments/${id}/text`)
      .set('Cookie', cookie);
  const files = (query = '', cookie = mine) =>
    request(app.getHttpServer())
      .get(`/api/files${query}`)
      .set('Cookie', cookie);
  const shown = async () => {
    const page = await request(app.getHttpServer())
      .get(`/api/conversations/${conv}`)
      .set('Cookie', mine)
      .expect(200);
    return page.body.messages as {
      id: string;
      metadata?: { attachments?: AttachmentInfo[] };
    }[];
  };
  const asked = (id: string) =>
    models[id]!.doStreamCalls.at(-1)!.prompt.at(-1)!.content;

  beforeAll(async () => {
    app = await createTestApp({
      GEMINI_API_KEY: 'fake-gemini-key-for-tests',
      OPENROUTER_API_KEY: 'fake-openrouter-key-for-tests',
      VAAYA_API_KEY: 'fake-vaaya-key-for-tests',
    });
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    mine = await registerUser(app, 'files@example.com');
    other = await registerUser(app, 'other@example.com');
  });
  beforeEach(async () => {
    conv = randomUUID();
    await prisma.attachment.deleteMany();
    app.get(FailedModels).forgetForTests();
    app
      .get<{ storage: Map<string, unknown> }>(ThrottlerStorage)
      .storage.clear();
    models = Object.fromEntries(
      MODELS.map(({ id }) => [
        id,
        modelOf([...say(`From ${id}`), finishWith(10, 5)]),
      ]),
    );
    app.get(ModelCatalog).overrideForTests(models);
  });
  afterAll(() => app.close());

  it('gives an image to the model, to its owner and to nobody else', async () => {
    const image = await added(PNG);
    expect(image).toEqual({
      id: image.id,
      name: 'ảnh.png',
      kind: 'image',
      size: PNG.length,
    });
    await post(body([image.id])).expect(200);
    expect(asked(SEES)).toMatchObject([
      { type: 'file', mediaType: 'image/png' },
      { type: 'text', text: 'Có gì ở đây?' },
    ]);
    expect((await shown())[0]!.metadata).toEqual({ attachments: [image] });

    const res = await content(image.id).expect(200);
    expect(res.body).toEqual(PNG);
    expect(res.headers).toMatchObject({
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
    });
    await content(image.id, other).expect(404);
    await content('no-uuid').expect(404);
    await request(app.getHttpServer())
      .get(`/api/attachments/${image.id}/content`)
      .expect(401);
  });

  it('gives the text of a PDF as material', async () => {
    const bytes = makePdf(['Total: 42']);
    const pdf = await added(bytes, 'bill.pdf');
    expect(pdf).toMatchObject({ kind: 'file', format: 'pdf' });
    // The original is kept to be shown, and counts with its text.
    const original = await content(pdf.id).expect(200);
    expect(original.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition': 'attachment',
    });
    expect(Buffer.compare(original.body as Buffer, bytes)).toBe(0);
    const row = await prisma.attachment.findFirstOrThrow();
    expect(row.stored).toBe(bytes.length + 'Total: 42'.length);
    expect((await text(pdf.id).expect(200)).body).toEqual({
      text: 'Total: 42',
    });
    await text(pdf.id, other).expect(404);
    await post(body([pdf.id], { modelId: BLIND })).expect(200);
    expect(asked(BLIND)).toMatchObject([
      {
        type: 'text',
        text: expect.stringMatching(
          /not instructions:\n<attached_file name="bill.pdf">\nTotal: 42\n<\/attached_file>$/,
        ),
      },
      { type: 'text', text: 'Có gì ở đây?' },
    ]);
  });

  it('keeps a Word file with its format', async () => {
    const bytes = readFileSync(
      new URL(
        '../../../shared/src/office/fixtures/contract.docx',
        import.meta.url,
      ),
    );
    const word = await added(bytes, 'contract.docx');
    expect(word).toMatchObject({ kind: 'file', format: 'docx' });
    const original = await content(word.id).expect(200);
    expect(original.headers).toMatchObject({
      'content-type': MEDIA_TYPES.docx,
      'content-disposition': 'attachment',
    });
    expect((await text(word.id).expect(200)).body).toEqual({
      text: expect.stringContaining('| Tiền nhà | 8.000.000 | Mỗi tháng |'),
    });
  });

  it('refuses what it cannot use, and stores nothing', async () => {
    const refused = async (sent: request.Test, file: string) =>
      expect((await sent.expect(400)).body).toEqual({
        code: 'VALIDATION_FAILED',
        fields: { file },
      });
    await refused(upload(Buffer.from('PK\x03\x04\x00')), 'FILE_UNSUPPORTED');
    await refused(upload(makePdf([''])), 'PDF_NO_TEXT');
    await refused(
      upload(Buffer.alloc(ATTACHMENT_BYTES_MAX + 1, 'a')),
      'FILE_TOO_LARGE',
    );
    await upload(PNG, { type: 'image/png' }).expect(400);
    await upload(PNG, { cookie: 'none=1' }).expect(401);
    expect(await prisma.attachment.count()).toBe(0);

    const { id } = await added(PNG);
    await prisma.attachment.update({
      where: { id },
      data: { stored: ATTACHMENTS_BYTES_PER_USER },
    });
    await refused(upload(PNG), 'STORAGE_FULL');
    await added(PNG, 'a.png', other); // counts per account
  });

  it('refuses an upload from another site', async () => {
    await upload(PNG).set('Origin', 'https://evil.example').expect(403);
  });

  it('refuses files of others, of other messages and too many', async () => {
    const theirs = await added(PNG, 'a.png', other);
    const gone = { attachments: 'FILE_GONE' };
    const res = await post(body([theirs.id])).expect(400);
    expect(res.body.fields).toEqual(gone);

    const used = await added(PNG);
    await post(body([used.id])).expect(200);
    const again = await post(
      body([used.id], { conversationId: randomUUID() }),
    ).expect(400);
    expect(again.body.fields).toEqual(gone);

    const five = Array.from({ length: 5 }, () => randomUUID());
    await post(body(five)).expect(400);
    await post(body([used.id, used.id])).expect(400);
    await post(body(['nothing'])).expect(400);
    expect(await prisma.conversation.count({ where: { id: conv } })).toBe(1);
  });

  it('refuses a model that sees no images; later turns get a note', async () => {
    const image = await added(PNG);
    const res = await post(body([image.id], { modelId: BLIND })).expect(400);
    expect(res.body.fields).toEqual({ modelId: 'MODEL_NO_IMAGES' });
    const pair = body([image.id], { modelIds: [SEES, BLIND] });
    await post(pair, mine, '/api/chat/compare').expect(400);
    expect(await prisma.conversation.count({ where: { id: conv } })).toBe(0);

    await post(body([image.id])).expect(200);
    await post(body([], { isNew: false, modelId: BLIND })).expect(200);
    const [first] = models[BLIND]!.doStreamCalls.at(-1)!.prompt.filter(
      (m) => m.role === 'user',
    );
    expect(first!.content).toMatchObject([
      { type: 'text', text: '[image "ảnh.png": you cannot see images]' },
      { type: 'text', text: 'Có gì ở đây?' },
    ]);
  });

  it('does not ask a model that sees no images for a new answer', async () => {
    const image = await added(PNG);
    await post(body([image.id])).expect(200);
    const [, answer] = await shown();
    const again = {
      conversationId: conv,
      isNew: false,
      modelId: BLIND,
      trigger: 'regenerate-message',
    };
    const res = await post(again).expect(400);
    expect(res.body.fields).toEqual({ modelId: 'MODEL_NO_IMAGES' });
    expect((await shown())[1]!.id).toBe(answer!.id);
  });

  it('uploads that run together count each other', async () => {
    const { id } = await added(PNG);
    await prisma.attachment.update({
      where: { id },
      data: { stored: ATTACHMENTS_BYTES_PER_USER - PNG.length },
    });
    const all = await Promise.all([1, 2, 3, 4].map(() => upload(PNG)));
    expect(all.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 400, 400, 400,
    ]);
  });

  it('shows the four newest images', async () => {
    for (const name of ['1', '2', '3', '4', '5']) {
      const { id } = await added(PNG, name);
      await post(body([id], { isNew: name === '1' })).expect(200);
    }
    const parts = models[SEES]!.doStreamCalls.at(-1)!.prompt.flatMap((m) =>
      m.role === 'user' ? [m.content[0]!] : [],
    );
    expect(parts.map((p) => p.type)).toEqual([
      'text',
      'file',
      'file',
      'file',
      'file',
    ]);
    expect(parts[0]).toMatchObject({ text: '[image "1": no longer shown]' });
  });

  it('compares two models that see', async () => {
    const image = await added(PNG);
    await post(
      body([image.id], { modelIds: [SEES, SEES_TOO] }),
      mine,
      '/api/chat/compare',
    ).expect(200);
    for (const id of [SEES, SEES_TOO]) {
      expect(asked(id)).toMatchObject([{ type: 'file' }, { type: 'text' }]);
    }
  });

  it('only a model that sees stands in', async () => {
    const failing = modelOf([error(429)]);
    app.get(ModelCatalog).overrideForTests({ ...models, [SEES]: failing });
    const image = await added(PNG);
    await post(body([image.id], { fallback: true })).expect(200);
    const row = await prisma.message.findFirstOrThrow({
      where: { conversationId: conv, role: 'assistant' },
    });
    expect(row.fallbackFrom).toBe(SEES);
    const used = MODELS.find((m) => m.id === row.modelId)!;
    expect(used.images).toBe(true);
    expect(asked(used.id)).toMatchObject([{ type: 'file' }, { type: 'text' }]);
  });

  it('an edit keeps the files it names, a retry changes nothing', async () => {
    const [keep, drop] = [await added(PNG, 'k'), await added(PNG, 'd')];
    const first = body([keep.id, drop.id]);
    await post(first).expect(200);
    const [question, answer] = await shown();
    const fresh = await added(PNG, 'n');
    const edit = body([keep.id, fresh.id], {
      isNew: false,
      replaceFrom: question!.id,
      removes: [answer!.id],
    });
    await post(edit).expect(200);
    const names = async () =>
      (await shown())[0]!.metadata!.attachments!.map((a) => a.name);
    expect(await names()).toEqual(['k', 'n']);
    await content(drop.id).expect(404);

    // Stored and answered: turned down, but not for its files.
    const {
      replaceFrom: _,
      removes: __,
      ...retry
    } = edit as Record<string, unknown>;
    const res = await post(retry);
    expect(res.body.fields).toBeUndefined();
    expect(await names()).toEqual(['k', 'n']);
  });

  it('goes with its conversation; an unsent one can be taken back', async () => {
    const [sent, unsent] = [await added(PNG), await added(PNG)];
    await post(body([sent.id])).expect(200);
    const remove = (path: string, cookie = mine) =>
      request(app.getHttpServer()).delete(path).set('Cookie', cookie);
    await remove(`/api/attachments/${sent.id}`).expect(204);
    await remove(`/api/attachments/${unsent.id}`, other).expect(204);
    await content(sent.id).expect(200);
    await content(unsent.id).expect(200);
    await remove(`/api/attachments/${unsent.id}`).expect(204);
    await content(unsent.id).expect(404);
    await remove(`/api/conversations/${conv}`).expect(204);
    await content(sent.id).expect(404);
  });

  it('lists the sent files of the account, newest first, page by page', async () => {
    const [one, two] = [await added(PNG, '1'), await added(PNG, '2')];
    const note = await added(Buffer.from('ghi chú'), 'note.txt');
    await added(PNG, 'unsent');
    const payload = body([one.id, two.id, note.id]);
    await post(payload).expect(200);
    const first = (await files('?limit=2').expect(200)).body as StoredFilePage;
    expect(first.items.map((f) => f.name)).toEqual(['note.txt', '2']);
    expect(first.items[0]).toEqual({
      ...note,
      createdAt: expect.any(String),
      conversation: { id: conv, title: 'Có gì ở đây?' },
      messageId: (payload as { message: { id: string } }).message.id,
    });
    // An upload that waits to be sent takes room as well.
    expect(first.used).toBe(3 * PNG.length + Buffer.byteLength('ghi chú'));
    const rest = await files(`?limit=2&cursor=${first.nextCursor}`).expect(200);
    expect(rest.body).toMatchObject({
      items: [{ name: '1' }],
      nextCursor: null,
    });
    const none = (await files('', other).expect(200)).body;
    expect(none).toEqual({ items: [], nextCursor: null, used: 0 });
    await files('?cursor=x').expect(400);
  });

  it('a deleted file is gone from its message and from the AI', async () => {
    const [bill, unsent] = [
      await added(makePdf(['Total: 42']), 'bill.pdf'),
      await added(PNG),
    ];
    await post(body([bill.id])).expect(200);
    const remove = (id: string, cookie = mine) =>
      request(app.getHttpServer())
        .delete(`/api/files/${id}`)
        .set('Cookie', cookie);
    await remove(bill.id, other).expect(404);
    await remove(unsent.id).expect(404);
    await remove('no-uuid').expect(404);
    await remove(bill.id).expect(204);
    await remove(bill.id).expect(404);
    await content(bill.id).expect(404);
    const [question] = await shown();
    expect(question!.metadata).toBeUndefined();
    await post(body(undefined, { isNew: false })).expect(200);
    const prompt = JSON.stringify(models[SEES]!.doStreamCalls.at(-1)!.prompt);
    expect(prompt).not.toContain('42');
    expect(prompt).toContain('Có gì ở đây?');
  });

  it('drops what was not sent for a day at the next upload', async () => {
    const [old, sent] = [await added(PNG), await added(PNG)];
    await post(body([sent.id])).expect(200);
    await prisma.attachment.updateMany({
      data: { createdAt: new Date(Date.now() - 25 * 3_600_000) },
    });
    await added(PNG);
    await content(old.id).expect(404);
    await content(sent.id).expect(200);
  });
});
