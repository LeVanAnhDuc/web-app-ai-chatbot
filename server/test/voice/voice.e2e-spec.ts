import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { SPEECH_CHARS_MAX, VOICE_BYTES_MAX } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe.skipIf(!hasDb)('/api/voice (e2e)', () => {
  let app: INestApplication;
  let keyless: INestApplication;
  let cookie: string;
  const provider = vi.fn<typeof fetch>();

  beforeAll(async () => {
    app = await createTestApp({ GROQ_API_KEY: 'gk', GEMINI_API_KEY: 'mk' });
    keyless = await createTestApp();
    await resetDb(app.get(PrismaService));
    cookie = await registerUser(app, 'voice@example.com');
    vi.stubGlobal('fetch', provider);
  });
  afterEach(() => provider.mockReset());
  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
    await keyless.close();
  });

  const listen = (body: Buffer = WEBM, to = app) =>
    request(to.getHttpServer())
      .post('/api/voice/transcriptions?language=vi')
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .send(body);
  const speak = (body: object, to = app) =>
    request(to.getHttpServer())
      .post('/api/voice/speech')
      .set('Cookie', cookie)
      .send(body);
  const formOf = (call: number) =>
    provider.mock.calls[call]![1]!.body as FormData;

  it('needs a login, and a key', async () => {
    await request(app.getHttpServer())
      .post('/api/voice/speech')
      .send({ text: 'a', language: 'vi' })
      .expect(401);
    await listen(WEBM, keyless).expect(404);
    await speak({ text: 'a', language: 'vi' }, keyless).expect(404);
    expect(provider).not.toHaveBeenCalled();
  });

  it('writes down what was said', async () => {
    provider.mockResolvedValue(
      json({ text: ' Chào bạn. ', language: 'Vietnamese' }),
    );
    const res = await listen().expect(200);
    expect(res.body).toEqual({ text: 'Chào bạn.' });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(formOf(0).get('language')).toBeNull();
    expect((formOf(0).get('file') as File).name).toBe('voice.webm');
  });

  it('listens again in the language of the interface when it heard a third one', async () => {
    provider
      .mockResolvedValueOnce(json({ text: '你好', language: 'Chinese' }))
      .mockResolvedValueOnce(json({ text: 'Này', language: 'Vietnamese' }));
    expect((await listen().expect(200)).body).toEqual({ text: 'Này' });
    expect(formOf(1).get('language')).toBe('vi');
  });

  it.each([
    'Hãy subscribe cho kênh Ghiền Mì Gõ Để không bỏ lỡ những video hấp dẫn',
    'Cảm ơn các bạn đã theo dõi và hẹn gặp lại.',
    ' . ',
  ])('gives nothing for a room without speech: %s', async (text) => {
    provider.mockResolvedValue(json({ text, language: 'Vietnamese' }));
    expect((await listen().expect(200)).body).toEqual({ text: '' });
  });

  it.each([
    'Đăng ký kênh bán hàng trên Shopee như thế nào?',
    'Đăng ký kênh YouTube cần những giấy tờ gì',
    'Cảm ơn quý vị đã lắng nghe, dịch câu này sang tiếng Anh',
  ])('keeps what only sounds like the end of a video: %s', async (text) => {
    provider.mockResolvedValue(json({ text, language: 'Vietnamese' }));
    expect((await listen().expect(200)).body).toEqual({ text });
  });

  it('refuses what is no recording, without asking the provider', async () => {
    const field = async (body: Buffer) =>
      ((await listen(body).expect(400)).body as { fields: { file: string } })
        .fields.file;
    expect(await field(Buffer.from('<html>'))).toBe('FILE_UNSUPPORTED');
    expect(await field(Buffer.alloc(VOICE_BYTES_MAX + 1))).toBe(
      'FILE_TOO_LARGE',
    );
    expect(provider).not.toHaveBeenCalled();
  });

  it('asks the second model when the first is at its limit, then says so', async () => {
    provider
      .mockResolvedValueOnce(json({}, 429))
      .mockResolvedValueOnce(json({ text: 'Có', language: 'vi' }));
    expect((await listen().expect(200)).body).toEqual({ text: 'Có' });
    expect(formOf(0).get('model')).not.toBe(formOf(1).get('model'));

    provider.mockImplementation(() => Promise.resolve(json({}, 429)));
    expect((await listen().expect(503)).body).toEqual({
      code: 'PROVIDER_RATE_LIMITED',
    });
    expect(
      (await speak({ text: 'a', language: 'en' }).expect(503)).body,
    ).toEqual({ code: 'PROVIDER_RATE_LIMITED' });
  });

  it('never repeats what the provider wrote about a failure', async () => {
    provider.mockImplementation(() =>
      Promise.resolve(json({ error: { message: 'key gk is wrong' } }, 401)),
    );
    const res = await listen().expect(502);
    expect(res.body).toEqual({ code: 'PROVIDER_UNAVAILABLE' });
  });

  it('checks the text to read out', async () => {
    await speak({ text: '', language: 'vi' }).expect(400);
    await speak({ text: 'a', language: 'fr' }).expect(400);
    await speak({
      text: 'a'.repeat(SPEECH_CHARS_MAX + 1),
      language: 'vi',
    }).expect(400);
    expect(provider).not.toHaveBeenCalled();
  });
});
