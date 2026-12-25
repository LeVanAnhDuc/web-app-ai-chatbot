import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { Skill } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';
import { registerUser } from '../utils/register.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

const DICH = {
  name: 'dich',
  description: 'Dịch Anh – Việt',
  instructions: 'Dịch đoạn văn người dùng gửi.',
};

describe.skipIf(!hasDb)('/api/skills (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let cookieA: string;
  let cookieB: string;
  let userA: string;

  const server = () => app.getHttpServer();
  const list = (cookie: string) =>
    request(server()).get('/api/skills').set('Cookie', cookie);
  const create = (cookie: string, body: unknown = DICH) =>
    request(server())
      .post('/api/skills')
      .set('Cookie', cookie)
      .send(body as object);
  const patch = (cookie: string, id: string, body: unknown) =>
    request(server())
      .patch(`/api/skills/${id}`)
      .set('Cookie', cookie)
      .send(body as object);
  const del = (cookie: string, id: string) =>
    request(server()).delete(`/api/skills/${id}`).set('Cookie', cookie);
  const made = async (cookie: string, body: unknown = DICH): Promise<Skill> =>
    (await create(cookie, body).expect(201)).body.skill as Skill;
  const seed = (count: number) =>
    prisma.skill.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        userId: userA,
        name: `s-${i}`,
        description: 'd',
        instructions: 'i',
      })),
    });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    cookieA = await registerUser(app, 'skill-a@example.com');
    cookieB = await registerUser(app, 'skill-b@example.com');
    userA = (
      await prisma.user.findUniqueOrThrow({
        where: { email: 'skill-a@example.com' },
      })
    ).id;
  });
  beforeEach(async () => {
    await prisma.skill.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it('401 without the cookie on every route', async () => {
    const id = randomUUID();
    await request(server()).get('/api/skills').expect(401);
    await request(server()).post('/api/skills').send(DICH).expect(401);
    await request(server()).patch(`/api/skills/${id}`).send({}).expect(401);
    await request(server()).delete(`/api/skills/${id}`).expect(401);
  });

  it('creates, lists by name, updates and deletes', async () => {
    const review = await made(cookieA, { ...DICH, name: 'review' });
    const dich = await made(cookieA);
    expect(dich).toEqual({ id: expect.any(String), ...DICH });
    expect((await list(cookieA).expect(200)).body).toEqual({
      skills: [dich, review],
    });

    const res = await patch(cookieA, dich.id, {
      name: 'dich-2',
      instructions: ' Mới ',
    }).expect(200);
    expect(res.body.skill).toEqual({
      ...dich,
      name: 'dich-2',
      instructions: 'Mới',
    });

    await del(cookieA, dich.id).expect(204);
    await del(cookieA, dich.id).expect(404);
    expect((await list(cookieA)).body).toEqual({ skills: [review] });
  });

  it.each(['Dich', 'dịch', 'a'.repeat(33), 'a b', '/dich', 'dich\n'])(
    '400 NAME_INVALID for %j',
    async (name) => {
      const res = await create(cookieA, { ...DICH, name });
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual({ name: 'NAME_INVALID' });
    },
  );

  it('accepts a 32-character name and the exact text limits', async () => {
    await made(cookieA, {
      name: 'a'.repeat(32),
      description: '😀'.repeat(120),
      instructions: '😀'.repeat(4000),
    });
  });

  it('reports every bad field at once', async () => {
    const res = await create(cookieA, {
      name: '',
      description: 'x'.repeat(121),
      instructions: 'x'.repeat(4001),
    });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({
      name: 'REQUIRED',
      description: 'TEXT_TOO_LONG',
      instructions: 'TEXT_TOO_LONG',
    });
    const blank = await create(cookieA, {
      name: 'a',
      description: ' \u0000 ',
      instructions: '\n',
    });
    expect(blank.body.fields).toEqual({
      description: 'REQUIRED',
      instructions: 'REQUIRED',
    });
  });

  it('409 NAME_TAKEN for a duplicate, while another user may use the name', async () => {
    await made(cookieA);
    const again = await create(cookieA);
    expect(again.status).toBe(409);
    expect(again.body).toEqual({
      code: 'VALIDATION_FAILED',
      fields: { name: 'NAME_TAKEN' },
    });
    await made(cookieB);

    const other = await made(cookieA, { ...DICH, name: 'other' });
    const rename = await patch(cookieA, other.id, { name: 'dich' });
    expect(rename.status).toBe(409);
    expect(rename.body.fields).toEqual({ name: 'NAME_TAKEN' });
    await patch(cookieA, other.id, { name: 'other' }).expect(200);
  });

  it('400 for null in a patch, never a 500', async () => {
    const skill = await made(cookieA);
    const res = await patch(cookieA, skill.id, { name: null });
    expect(res.status).toBe(400);
  });

  it('409 LIMIT_REACHED for the 51st skill', async () => {
    await seed(50);
    const res = await create(cookieA);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ code: 'LIMIT_REACHED' });
    await made(cookieB);
  });

  it('lets exactly one of two parallel creates through at 49', async () => {
    await seed(49);
    const results = await Promise.all([
      create(cookieA, { ...DICH, name: 'x' }).then((r) => r.status),
      create(cookieA, { ...DICH, name: 'y' }).then((r) => r.status),
    ]);
    expect(results.toSorted((a, b) => a - b)).toEqual([201, 409]);
    expect(await prisma.skill.count({ where: { userId: userA } })).toBe(50);
  });

  it("404 for another user's skill, which stays unchanged", async () => {
    const skill = await made(cookieA);
    const res = await patch(cookieB, skill.id, { name: 'hacked' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'NOT_FOUND' });
    await del(cookieB, skill.id).expect(404);
    expect((await list(cookieB)).body).toEqual({ skills: [] });
    expect((await list(cookieA)).body).toEqual({ skills: [skill] });
  });

  it('404 for a malformed id', async () => {
    await patch(cookieA, 'nope', { name: 'x' }).expect(404);
    await del(cookieA, 'nope').expect(404);
  });
});
