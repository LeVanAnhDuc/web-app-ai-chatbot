import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { SearchHit, SearchPage } from '@ai-chatbot/shared';
import { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { ProjectsService } from '../../src/modules/projects/projects.service.js';
import { normalizeSearch } from '../../src/modules/search/normalize.js';
import { createTestApp } from '../utils/test-app.js';
import { resetDb } from '../utils/db.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);
if (!hasDb) {
  console.warn('DATABASE_URL_TEST is not set - skipping e2e suite');
}

async function register(app: INestApplication, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password: 'matkhau2026' })
    .expect(201);
  const raw = res.headers['set-cookie'] as unknown as string[];
  return raw.find((c) => c.startsWith('access_token='))!.split(';')[0]!;
}

/** The highlighted pieces of a hit. */
const marked = (hit: SearchHit): string[] => {
  const text = {
    project: () => (hit as { name: string }).name,
    title: () => (hit as { title: string }).title,
    message: () => (hit as { snippet: string }).snippet,
  }[hit.kind]();
  return hit.matches.map(([a, b]) => text.slice(a, b));
};

describe.skipIf(!hasDb)('GET /api/search (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let conversations: ConversationsService;
  let projects: ProjectsService;
  let cookieA: string;
  let cookieB: string;
  let userA: string;
  let userB: string;
  const T0 = Date.UTC(2026, 0, 1);

  const get = (cookie: string, params: Record<string, string>) =>
    request(app.getHttpServer())
      .get(`/api/search?${new URLSearchParams(params).toString()}`)
      .set('Cookie', cookie);
  const search = async (
    q: string,
    more: Record<string, string> = {},
    cookie = cookieA,
  ) => (await get(cookie, { q, ...more }).expect(200)).body as SearchPage;

  /** Through the service, so the search columns are written the way the app writes them. */
  async function seed(
    title: string,
    texts: string[] = ['...'],
    opts: { userId?: string; at?: number; projectId?: string } = {},
  ): Promise<string> {
    const id = randomUUID();
    await conversations.createWithFirstMessage(
      opts.userId ?? userA,
      id,
      title,
      { id: 'm0', text: texts[0]! },
    );
    for (let i = 1; i < texts.length; i++) {
      if (i % 2 === 0) {
        await conversations.saveUserMessage(id, {
          id: `m${i}`,
          text: texts[i]!,
        });
      } else {
        await conversations.putAssistant(id, {
          id: `m${i}`,
          text: texts[i]!,
          modelId: 'gemini-x',
          status: 'complete',
        });
      }
    }
    if (opts.at !== undefined || opts.projectId !== undefined) {
      await prisma.conversation.update({
        where: { id },
        data: {
          projectId: opts.projectId,
          ...(opts.at === undefined
            ? {}
            : { lastMessageAt: new Date(opts.at) }),
        },
      });
    }
    return id;
  }

  /** Through the service too, for the same reason. */
  async function seedProject(
    name: string,
    opts: { userId?: string; at?: number } = {},
  ): Promise<string> {
    const { id } = await projects.create(opts.userId ?? userA, { name });
    if (opts.at !== undefined) {
      await prisma.project.update({
        where: { id },
        data: { updatedAt: new Date(opts.at) },
      });
    }
    return id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    conversations = app.get(ConversationsService);
    projects = app.get(ProjectsService);
    await resetDb(prisma);
    // Registering is rate limited: do it once, then only clear conversations.
    cookieA = await register(app, 'a@example.com');
    cookieB = await register(app, 'b@example.com');
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    userA = await idOf('a@example.com');
    userB = await idOf('b@example.com');
  });
  beforeEach(async () => {
    await prisma.conversation.deleteMany();
    await prisma.project.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it('finds a title and a message without accents, words in any order', async () => {
    const byTitle = await seed('Cấu hình ESLint cho React', ['...'], {
      at: T0,
    });
    const byMessage = await seed('Dựng dự án Vite', [
      'Bắt đầu thế nào?',
      'React của bạn chưa nhận file cấu hình.',
    ]);
    await seed('Công thức bún bò', ['Nấu cho 4 người']);
    const page = await search('cau hinh react');
    expect(page.nextCursor).toBeNull();
    expect(page.items.map((h) => [h.kind, h.id])).toEqual([
      ['title', byTitle],
      ['message', byMessage],
    ]);
    const [title, message] = page.items as [SearchHit, SearchHit];
    expect(title).toMatchObject({
      title: 'Cấu hình ESLint cho React',
      lastMessageAt: new Date(T0).toISOString(),
    });
    expect(marked(title)).toEqual(['Cấu', 'hình', 'React']);
    expect(message).toMatchObject({
      title: 'Dựng dự án Vite',
      messageId: 'm1',
      role: 'assistant',
      snippet: 'React của bạn chưa nhận file cấu hình.',
    });
    expect(marked(message)).toEqual(['React', 'cấu', 'hình']);
  });

  it('matches accented queries, đ, upper case and parts of a word', async () => {
    const id = await seed('Lên lịch đi Đà Lạt');
    for (const q of ['Đà Lạt', 'da lat', 'ĐÀ', 'đà lạt'.normalize('NFD')]) {
      expect((await search(q)).items.map((h) => h.id)).toEqual([id]);
    }
    expect((await search('lat xyz')).items).toEqual([]);
  });

  it('does not match words split over two messages, or over title and message', async () => {
    await seed('Câu hỏi về React', ['cấu hình ở đâu', 'react là gì']);
    expect((await search('cau hinh react')).items).toEqual([]);
  });

  it('treats %, _ and \\ as plain characters', async () => {
    const percent = await seed('Tăng 100% doanh thu');
    const underscore = await seed('Biến a_b trong C');
    const backslash = await seed('Đường dẫn C:\\temp');
    await seed('Tăng 1000 doanh thu, axb');
    const ids = async (q: string) =>
      (await search(q)).items.map((hit) => hit.id);
    expect(await ids('100%')).toEqual([percent]);
    expect(await ids('a_b')).toEqual([underscore]);
    expect(await ids('c:\\t')).toEqual([backslash]);
    expect(await ids('%%')).toEqual([]);
  });

  it('lists a conversation matching by title and message once, as a title', async () => {
    const id = await seed('React là gì', ['React là gì', 'React là thư viện']);
    const { items } = await search('react');
    expect(items.map((h) => [h.kind, h.id])).toEqual([['title', id]]);
  });

  it('shows the newest matching message of a conversation', async () => {
    await seed('Hỏi đáp', ['react cũ', 'react mới', 'câu khác']);
    const { items } = await search('react');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'message', messageId: 'm1' });
  });

  it('shows the matching part of a long message', async () => {
    await seed('Dài', [`${'lorem '.repeat(3000)}cấu hình`]);
    const [hit] = (await search('cau hinh')).items;
    expect(marked(hit!)).toEqual(['cấu', 'hình']);
    expect((hit as { snippet: string }).snippet.length).toBeLessThan(130);
  });

  it('pages 25 hits as 20 + 5 across the kinds, also when one is added between', async () => {
    const titles: string[] = [];
    const messages: string[] = [];
    for (let i = 0; i < 12; i++) {
      titles.unshift(await seed(`react ${i}`, ['...'], { at: T0 + i }));
    }
    for (let i = 0; i < 13; i++) {
      messages.unshift(await seed(`khác ${i}`, ['react'], { at: T0 + i }));
    }
    const p1 = await search('react');
    expect(p1.items).toHaveLength(20);
    expect(p1.nextCursor).toEqual(expect.any(String));
    await seed('react mới chen vào', ['react']);
    await seed('khác mới chen vào', ['react']);
    const p2 = await search('react', { cursor: p1.nextCursor! });
    expect(p2.items).toHaveLength(5);
    expect(p2.nextCursor).toBeNull();
    expect([...p1.items, ...p2.items].map((h) => h.id)).toEqual([
      ...titles,
      ...messages,
    ]);
  });

  it('pages one by one through equal times and the exact kind boundary', async () => {
    const all = new Set<string>();
    for (let i = 0; i < 3; i++) {
      all.add(await seed(`react ${i}`, ['...'], { at: T0 }));
      all.add(await seed(`khác ${i}`, ['react'], { at: T0 }));
    }
    for (const limit of ['1', '2', '3']) {
      const seen: SearchHit[] = [];
      let cursor: string | null = null;
      do {
        const page: SearchPage = await search('react', {
          limit,
          ...(cursor ? { cursor } : {}),
        });
        seen.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen.map((h) => h.kind)).toEqual([
        'title',
        'title',
        'title',
        'message',
        'message',
        'message',
      ]);
      expect(new Set(seen.map((h) => h.id))).toEqual(all);
    }
    // Exactly full with nothing left: no empty extra page.
    expect((await search('react', { limit: '6' })).nextCursor).toBeNull();
  });

  it('lists projects first, with their conversation count', async () => {
    const id = await seedProject('Học React: cấu hình và triển khai');
    const inside = await seed('Cấu hình ESLint cho React', ['...'], {
      projectId: id,
      at: T0,
    });
    const byMessage = await seed('Dựng dự án', ['react chưa nhận cấu hình'], {
      projectId: id,
    });
    const outside = await seed('React, cấu hình', ['...'], { at: T0 + 1 });
    await seedProject('Ôn IELTS');
    const { items } = await search('cau hinh react');
    expect(items.map((h) => [h.kind, h.id])).toEqual([
      ['project', id],
      ['title', outside],
      ['title', inside],
      ['message', byMessage],
    ]);
    expect(items[0]).toEqual({
      kind: 'project',
      id,
      name: 'Học React: cấu hình và triển khai',
      matches: expect.any(Array),
      conversationCount: 2,
    });
    expect(marked(items[0]!)).toEqual(['React', 'cấu', 'hình']);
    const ref = { id, name: 'Học React: cấu hình và triển khai' };
    expect(items[1]).toMatchObject({ project: null });
    expect(items[2]).toMatchObject({ project: ref });
    expect(items[3]).toMatchObject({ project: ref });
  });

  it('pages one by one across the three kinds without duplicates', async () => {
    const expected: string[] = [];
    for (let i = 0; i < 3; i++) {
      expected.push(await seedProject(`react ${i}`, { at: T0 }));
      expected.push(await seed(`react ${i}`, ['...'], { at: T0 }));
      expected.push(await seed(`khác ${i}`, ['react'], { at: T0 }));
    }
    for (const limit of ['1', '2', '3', '4']) {
      const seen: SearchHit[] = [];
      let cursor: string | null = null;
      do {
        const page: SearchPage = await search('react', {
          limit,
          ...(cursor ? { cursor } : {}),
        });
        seen.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen.map((h) => h.kind)).toEqual(
        ['project', 'title', 'message'].flatMap((k) => [k, k, k]),
      );
      expect(new Set(seen.map((h) => h.id))).toEqual(new Set(expected));
    }
  });

  it('a renamed project is found by its new name only', async () => {
    const id = await seedProject('Tên cũ');
    const inside = await seed('react', ['...'], { projectId: id });
    await request(app.getHttpServer())
      .patch(`/api/projects/${id}`)
      .set('Cookie', cookieA)
      .send({ name: 'Đồ án' })
      .expect(200);
    expect((await search('ten cu')).items).toEqual([]);
    expect((await search('do an')).items.map((h) => h.id)).toEqual([id]);
    expect((await search('react')).items).toMatchObject([
      { id: inside, project: { id, name: 'Đồ án' } },
    ]);
  });

  it("never returns another user's projects", async () => {
    await seedProject('React của B', { userId: userB });
    expect((await search('react')).items).toEqual([]);
    expect((await search('react', {}, cookieB)).items).toHaveLength(1);
  });

  it('a rename moves the hit to the new name', async () => {
    const id = await seed('Tên cũ');
    await request(app.getHttpServer())
      .patch(`/api/conversations/${id}`)
      .set('Cookie', cookieA)
      .send({ title: 'Đặt lại' })
      .expect(200);
    expect((await search('ten cu')).items).toEqual([]);
    expect((await search('dat lai')).items.map((h) => h.id)).toEqual([id]);
  });

  it('a regenerated answer is found by its new text only', async () => {
    const id = await seed('Hỏi', ['câu hỏi', 'phương án cũ']);
    await conversations.putAssistant(
      id,
      {
        id: 'm2',
        text: 'giải pháp mới',
        modelId: 'gemini-x',
        status: 'complete',
      },
      'm1',
    );
    expect((await search('phuong an')).items).toEqual([]);
    expect((await search('giai phap')).items).toMatchObject([
      { id, messageId: 'm2' },
    ]);
  });

  it("never returns another user's conversations", async () => {
    await seed('React của B', ['react bí mật'], { userId: userB });
    await seed('Khác của B', ['react bí mật'], { userId: userB });
    expect((await search('react')).items).toEqual([]);
    expect((await search('react', {}, cookieB)).items).toHaveLength(2);
  });

  it('a query of only accents finds nothing instead of everything', async () => {
    await seed('React');
    expect(await search('\u0301\u0301')).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('401 without the cookie', async () => {
    await request(app.getHttpServer()).get('/api/search?q=react').expect(401);
  });

  it.each([
    [{}],
    [{ q: 'a' }],
    [{ q: '  a  ' }],
    [{ q: 'a'.repeat(101) }],
    [{ q: 'react', cursor: '%%%' }],
    [
      {
        q: 'react',
        cursor: Buffer.from(
          JSON.stringify({
            kind: 'nope',
            lastMessageAt: '2026-12-21T10:20:30.123Z',
            id: randomUUID(),
          }),
        ).toString('base64url'),
      },
    ],
    [{ q: 'react', limit: '101' }],
    [{ q: 'react', limit: '0' }],
  ] as Record<string, string>[][])('400 for %j', async (params) => {
    const res = await get(cookieA, params!).expect(400);
    expect((res.body as { code: string }).code).toBe('VALIDATION_FAILED');
  });

  it('accepts exactly 2 and 100 characters', async () => {
    await get(cookieA, { q: 'ab' }).expect(200);
    await get(cookieA, { q: 'á'.repeat(100).normalize('NFD') }).expect(200);
  });

  it('the migration fills the columns of existing rows like the app does', async () => {
    const samples = [
      'Cấu hình Đường ĐI',
      'Ưu tiên: ở Huế, nghỉ Tết — 100% a_b',
      'Kỹ thuật ĐẶT TÊN biến'.normalize('NFD'),
      'emoji 👍 và “ngoặc”\nxuống dòng',
    ];
    const ids: string[] = [];
    for (const text of samples) {
      const id = randomUUID();
      ids.push(id);
      await prisma.conversation.create({
        data: { id, userId: userA, title: text, lastMessageAt: new Date() },
      });
      await prisma.message.create({
        data: {
          id: 'm',
          conversationId: id,
          role: 'user',
          parts: [{ type: 'text', text }],
        },
      });
    }
    const dir = join(import.meta.dirname, '../../prisma/migrations');
    const name = readdirSync(dir).find((n) => n.endsWith('_add_search'))!;
    const updates = readFileSync(join(dir, name, 'migration.sql'), 'utf8')
      .replace(/^--.*$/gm, '')
      .split(';')
      .filter((s) => /^\s*UPDATE/.test(s));
    expect(updates).toHaveLength(2);
    for (const sql of updates) await prisma.$executeRawUnsafe(sql);
    for (const [i, id] of ids.entries()) {
      const row = await prisma.conversation.findUniqueOrThrow({
        where: { id },
        include: { messages: true },
      });
      expect(row.titleSearch).toBe(normalizeSearch(samples[i]!));
      expect(row.messages[0]!.searchText).toBe(normalizeSearch(samples[i]!));
    }
  });
});
