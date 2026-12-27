import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { MockLanguageModelV4 } from 'ai/test';
import { excelText, readWord, unpack } from '@ai-chatbot/shared/office';
import type { AttachmentInfo, FileVersions } from '@ai-chatbot/shared';
import { callTool, finishTools, steps } from '../utils/answer-run.js';
import type { Chunk } from '../utils/answer-run.js';
import {
  callsOf,
  concludes,
  MODEL,
  startChatWithApps,
} from '../utils/chat-apps.js';
import type { ChatWithApps } from '../utils/chat-apps.js';

const hasDb = Boolean(process.env.DATABASE_URL_TEST);

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../shared/src/office/fixtures/${name}`, import.meta.url),
  );
const calls = (...list: [string, object][]): Chunk[] => [
  ...list.map(([tool, input], i) =>
    callTool(`${tool}${i}`, JSON.stringify(input), tool),
  ),
  finishTools(10, 5),
];
const setCell = (cell: string, value: string) => ({
  file: 'sales.xlsx',
  edits: [{ action: 'set', sheet: 'Doanh thu', cell, values: [[value]] }],
});

describe.skipIf(!hasDb)('Word and Excel files in a chat (e2e)', () => {
  let chat: ChatWithApps;

  const http = () => request(chat.app.getHttpServer());
  let cookie: string;
  const upload = async (name: string) => {
    const res = await http()
      .post('/api/attachments')
      .set('Cookie', cookie)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', name)
      .send(fixture(name))
      .expect(201);
    return res.body as AttachmentInfo;
  };
  const save = (id: string, bytes: Uint8Array, as = cookie) =>
    http()
      .post(`/api/attachments/${id}/versions`)
      .set('Cookie', as)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from(bytes));
  const versionsOf = async (id: string) =>
    (await chat.get(`/attachments/${id}/versions`).expect(200))
      .body as FileVersions;
  const partsOf = async (id: string) =>
    unpack(
      new Uint8Array(
        (
          await chat
            .get(`/attachments/${id}/content`)
            .responseType('blob')
            .expect(200)
        ).body as Buffer,
      ),
    );
  const toolsOf = (model: MockLanguageModelV4) =>
    (model.doStreamCalls[0]!.tools ?? [])
      .map((t) => t.name)
      .filter((n) => !n.startsWith('alpha'));
  const said = (model: MockLanguageModelV4) =>
    JSON.stringify(model.doStreamCalls[0]!.prompt.at(-1));
  const results = async () =>
    callsOf((await chat.answers()).at(-1)!.parts).map((p) =>
      p.state === 'output-error' ? p.errorText : p.output,
    );

  beforeAll(async () => {
    chat = await startChatWithApps();
    cookie = chat.cookie;
  });
  beforeEach(async () => {
    await chat.reset();
    await chat.prisma.attachment.deleteMany();
  });
  afterAll(() => chat.close());

  it('has the tools only when the chat is about such files', async () => {
    const plain = chat.useModel(steps(concludes()));
    await chat.ask().expect(200);
    expect(toolsOf(plain)).toEqual([]);

    const asked = chat.useModel(steps(concludes()));
    await chat
      .next({ message: chat.question('Lập giúp tôi một BẢNG TÍNH chi tiêu') })
      .expect(200);
    expect(toolsOf(asked)).toEqual([
      'office_read',
      'word_edit',
      'excel_edit',
      'word_create',
      'excel_create',
    ]);
    expect(JSON.stringify(asked.doStreamCalls[0]!.prompt[0])).toContain(
      'office_read',
    );
  });

  it('changes an Excel file as a new version and keeps the first', async () => {
    const file = await upload('sales.xlsx');
    chat.useModel(
      steps(
        calls(
          ['excel_edit', setCell('C3', '100')],
          ['excel_edit', setCell('C4', '0')],
        ),
        concludes(),
      ),
    );
    await chat.ask({ attachments: [file.id] }).expect(200);
    expect(await results()).toEqual([
      { fileId: file.id, name: 'sales.xlsx', format: 'xlsx', version: 2 },
      { fileId: file.id, name: 'sales.xlsx', format: 'xlsx', version: 3 },
    ]);
    const { items, ...rest } = await versionsOf(file.id);
    expect(rest).toEqual({ name: 'sales.xlsx', format: 'xlsx' });
    expect(items.map((v) => [v.version, v.author])).toEqual([
      [1, 'user'],
      [2, 'ai'],
      [3, 'ai'],
    ]);
    expect(items[0]!.id).toBe(file.id);
    expect(excelText(await partsOf(items[2]!.id), 40_000)).toContain(
      '2,100,084.00 {=SUM(E3:E12)}',
    );
    expect(await partsOf(file.id)).toEqual(
      unpack(new Uint8Array(fixture('sales.xlsx'))),
    );

    // The next question gets it as it is now.
    const next = chat.useModel(steps(concludes()));
    await chat.next().expect(200);
    const context = JSON.stringify(next.doStreamCalls[0]!.prompt);
    expect(context).toContain('version 3, last changed by you');
    expect(context).toContain('2,100,084.00');

    // It wrote, so it is not simply asked again.
    const { body } = await chat.get('/files').expect(200);
    expect(body.items).toHaveLength(1);
  });

  it('reads Word before it changes it', async () => {
    const file = await upload('contract.docx');
    const edit = {
      file: 'CONTRACT.docx',
      // Some models send a list as text.
      edits: JSON.stringify([
        { action: 'insert_after', block: 0, text: '# Phụ lục' },
      ]),
    };
    chat.useModel(
      steps(
        calls(['word_edit', edit]),
        calls(['office_read', { file: 'contract.docx' }]),
        calls(['word_edit', edit]),
        calls(['word_edit', edit]),
        concludes(),
      ),
    );
    await chat.ask({ attachments: [file.id] }).expect(200);
    const [first, read, edited, again] = await results();
    expect(first).toContain('read the file with office_read first');
    expect(read).toMatch(/^\[1\] /);
    expect(edited).toMatchObject({ version: 2, format: 'docx' });
    expect(again).toContain('read the file with office_read first');
    const { items } = await versionsOf(file.id);
    expect(items).toHaveLength(2);
    expect(readWord(await partsOf(items[1]!.id))[0]).toMatchObject({
      heading: 1,
      runs: [{ text: 'Phụ lục' }],
    });
  });

  it('makes files, which later turns and the list of files know', async () => {
    chat.useModel(
      steps(
        calls(
          [
            'excel_create',
            {
              name: 'Chi tiêu.xlsx',
              sheets: [
                {
                  name: 'T1',
                  rows: [
                    ['A', 'B'],
                    [1, '=A2*2'],
                  ],
                },
              ],
            },
          ],
          ['word_create', { name: 'Đơn xin', text: '# Đơn\nKính gửi' }],
        ),
        concludes(),
      ),
    );
    await chat.ask({ message: chat.question('tạo file excel') }).expect(200);
    const [excel, word] = (await results()) as { fileId: string }[];
    expect(excel).toMatchObject({ name: 'Chi tiêu.xlsx', version: 1 });
    expect(word).toMatchObject({ name: 'Đơn xin.docx', format: 'docx' });

    const next = chat.useModel(steps(concludes()));
    await chat.next().expect(200);
    expect(said(next)).toContain('You made this file in this chat');
    expect(said(next)).toContain('2 {=A2*2}');
    const { body } = await chat.get('/files').expect(200);
    expect(body.items).toMatchObject([
      {
        name: 'Đơn xin.docx',
        messageId: null,
        conversation: { id: chat.conv },
      },
      { name: 'Chi tiêu.xlsx' },
    ]);
    await chat.del(`/files/${excel!.fileId}`).expect(204);
    await chat.del(`/conversations/${chat.conv}`).expect(204);
    expect(await chat.prisma.attachment.count()).toBe(0);
  });

  it('tells the model what it cannot do', async () => {
    const file = await upload('sales.xlsx');
    chat.useModel(
      steps(
        calls(
          ['excel_edit', { ...setCell('C3', '1'), file: 'khac.xlsx' }],
          ['excel_edit', setCell('B1', '1')],
          ['excel_edit', { file: 'sales.xlsx', edits: 'abc' }],
          [
            'word_edit',
            { file: 'sales.xlsx', edits: [{ action: 'delete', block: 1 }] },
          ],
          ['excel_create', { name: 'x', sheets: [{ name: 'a/b', rows: [] }] }],
        ),
        concludes(),
      ),
    );
    await chat.ask({ attachments: [file.id] }).expect(200);
    expect(await results()).toEqual([
      'there is no such file here; there are "sales.xlsx"',
      expect.stringContaining('joined cell A1:E1'),
      'edits has to be a list that is not empty',
      'there is no such file in this chat',
      expect.stringContaining('the name of a sheet'),
    ]);
    expect(await chat.prisma.attachment.count()).toBe(1);
  });

  it('saves what the user changed, on the newest version only', async () => {
    const file = await upload('sales.xlsx');
    const bytes = fixture('sales.xlsx');
    // Not sent yet: it has no versions.
    await save(file.id, bytes).expect(404);
    chat.useModel(steps(concludes()));
    await chat.ask({ attachments: [file.id] }).expect(200);

    const { body } = await save(file.id, bytes).expect(201);
    expect(body).toMatchObject({ version: 2, author: 'user' });
    const stale = await save(file.id, bytes).expect(409);
    expect(stale.body.code).toBe('FILE_CHANGED');
    await save(body.id as string, bytes, chat.otherCookie).expect(404);
    const other = await save(body.id as string, fixture('contract.docx'));
    expect(other.body.fields).toEqual({ file: 'OFFICE_UNREADABLE' });
    await save('no-uuid', bytes).expect(404);
    expect((await versionsOf(body.id as string)).items).toHaveLength(2);
    await http()
      .get(`/api/attachments/${file.id}/versions`)
      .set('Cookie', chat.otherCookie)
      .expect(404);

    // A version is no file that could be sent, taken back or deleted.
    const sent = await chat.next({ attachments: [body.id] });
    expect(sent.body.fields).toEqual({ attachments: 'FILE_GONE' });
    await chat.del(`/attachments/${body.id}`).expect(204);
    await chat.del(`/files/${body.id}`).expect(404);
    expect(await chat.prisma.attachment.count()).toBe(2);

    const next = chat.useModel(steps(concludes()));
    await chat.next({ modelId: MODEL }).expect(200);
    expect(JSON.stringify(next.doStreamCalls[0]!.prompt)).toContain(
      'version 2, last changed by the user',
    );
    await chat.del(`/files/${file.id}`).expect(204);
    expect(await chat.prisma.attachment.count()).toBe(0);
  });
});
