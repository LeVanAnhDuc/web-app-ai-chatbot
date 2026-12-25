import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createTestApp } from '../../../test/utils/test-app.js';
import { resetDb } from '../../../test/utils/db.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PasswordHasher } from './password-hasher.js';
import { UsersService } from './users.service.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping users DB suite');
}

describe.skipIf(!hasDb)('UsersService (DB)', () => {
  let app: INestApplication;
  let users: UsersService;
  let prisma: PrismaService;
  let hasher: PasswordHasher;

  beforeAll(async () => {
    app = await createTestApp();
    users = app.get(UsersService);
    prisma = app.get(PrismaService);
    hasher = app.get(PasswordHasher);
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetDb(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  it('create returns {id,email,role} and stores only a hash', async () => {
    const user = await users.create('a@example.com', 'matkhau2026');
    expect(Object.keys(user).sort()).toEqual(['email', 'id', 'role']);
    expect(user.email).toBe('a@example.com');
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).not.toBe('matkhau2026');
    expect(row.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('create with a taken email throws 409 AUTH_EMAIL_TAKEN', async () => {
    await users.create('a@example.com', 'matkhau2026');
    const err = await users
      .create('a@example.com', 'matkhau2026')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiException);
    expect((err as ApiException).getStatus()).toBe(409);
    expect((err as ApiException).getResponse()).toMatchObject({
      code: 'AUTH_EMAIL_TAKEN',
    });
  });

  it('concurrent create of one email yields exactly one success', async () => {
    const results = await Promise.allSettled([
      users.create('race@example.com', 'matkhau2026'),
      users.create('race@example.com', 'matkhau2026'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.user.count()).toBe(1);
  });

  it('verifyCredentials returns the user for the right password', async () => {
    const created = await users.create('a@example.com', 'matkhau2026');
    const user = await users.verifyCredentials('a@example.com', 'matkhau2026');
    expect(user).toEqual(created);
    expect(user).not.toHaveProperty('passwordHash');
  });

  it('verifyCredentials returns null for a wrong password', async () => {
    await users.create('a@example.com', 'matkhau2026');
    expect(await users.verifyCredentials('a@example.com', 'sai')).toBeNull();
  });

  it('verifyCredentials for an unknown email runs the dummy hash and returns null', async () => {
    const spy = vi.spyOn(hasher, 'verifyAgainstDummy');
    expect(
      await users.verifyCredentials('nobody@example.com', 'matkhau2026'),
    ).toBeNull();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('findById returns null for an unknown uuid, the user otherwise', async () => {
    expect(
      await users.findById('00000000-0000-4000-8000-000000000000'),
    ).toBeNull();
    const created = await users.create('a@example.com', 'matkhau2026');
    const found = await users.findById(created.id);
    expect(found).toEqual(created);
    expect(found).not.toHaveProperty('passwordHash');
  });
});
