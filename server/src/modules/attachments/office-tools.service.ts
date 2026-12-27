import { Injectable, Logger } from '@nestjs/common';
import { dynamicTool, jsonSchema } from 'ai';
import type { JSONSchema7, ToolSet } from 'ai';
import { ATTACHMENT_TEXT_MAX, OFFICE_TOOLS_ID } from '@ai-chatbot/shared';
import type {
  ApiErrorBody,
  DocumentResult,
  OfficeLoss,
  ToolStepInfo,
} from '@ai-chatbot/shared';
import type {
  ExcelEdit,
  OfficeFormat,
  WordEdit,
} from '@ai-chatbot/shared/office';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ToolFailure } from '../plugins/tool-failure.js';
import { normalizeSearch } from '../search/normalize.js';
import { AttachmentsService } from './attachments.service.js';
import type { OfficeFile } from './attachments.service.js';
import { runFileJob } from './file-jobs.js';
import type { WrittenFile } from './file-jobs.js';

/** Of a file, in one answer of `office_read`. */
const READ_CHARS = 12_000;
/** Rows or columns that one change adds or takes out. */
const LINES_MAX = 1_000;
/** Newest questions that may have asked for a file. */
const QUESTIONS = 3;
/** Searched in what `normalizeSearch` makes of a question. */
const ASKS_FOR_FILES = /\b(?:word|excel|docx?|xlsx?|spreadsheet|bang tinh)\b/;

const infoOf = (
  label: string,
  access: ToolStepInfo['access'],
): ToolStepInfo => ({
  pluginId: OFFICE_TOOLS_ID,
  plugin: 'Word và Excel',
  label,
  access,
});

type Input = Record<string, unknown>;

/** Models give a list or an object as JSON in a text now and then. */
function parsed(value: unknown): unknown {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

const textIn = (input: Input, name: string): string => {
  const value = input[name];
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
};
const wholeIn = (input: Input, name: string): number | undefined => {
  const value = Number(input[name]);
  return Number.isInteger(value) && value >= 1 ? value : undefined;
};
const listIn = (input: Input, name: string): Input[] => {
  const value = parsed(input[name]);
  if (!Array.isArray(value) || value.length === 0) {
    throw new ToolFailure(`${name} has to be a list that is not empty`);
  }
  return value.map((item) => (parsed(item) ?? {}) as Input);
};
/** Rows of cells; a single row is taken as one. */
const rowsIn = (input: Input, name: string): string[][] => {
  const value = parsed(input[name]);
  if (!Array.isArray(value)) return [];
  const rows = value.some(Array.isArray) ? value : [value];
  return rows.map((row: unknown) =>
    (Array.isArray(row) ? row : [row]).map((cell: unknown) =>
      ['string', 'number', 'boolean'].includes(typeof cell) ? String(cell) : '',
    ),
  );
};

const WORD_ACTIONS = ['replace', 'insert_after', 'delete'] as const;
const EXCEL_ACTIONS = [
  'set',
  'insert_rows',
  'delete_rows',
  'insert_columns',
  'delete_columns',
  'add_sheet',
] as const;

function actionIn<T extends string>(input: Input, actions: readonly T[]): T {
  const action = actions.find((a) => a === input['action']);
  if (!action) throw new ToolFailure(`action is one of ${actions.join(', ')}`);
  return action;
}

const wordEdit = (input: Input): WordEdit => {
  const action = actionIn(input, WORD_ACTIONS);
  const block =
    action === 'insert_after' && Number(input['block']) === 0
      ? 0
      : wholeIn(input, 'block');
  if (block === undefined) {
    throw new ToolFailure('block is a number that office_read gave');
  }
  return { action, block, text: textIn(input, 'text') };
};

const excelEdit = (input: Input): ExcelEdit => {
  const count = wholeIn(input, 'count') ?? 1;
  if (count > LINES_MAX) {
    throw new ToolFailure(`count is at most ${LINES_MAX}`);
  }
  const cell = textIn(input, 'cell');
  return {
    action: actionIn(input, EXCEL_ACTIONS),
    sheet: textIn(input, 'sheet'),
    ...(cell && { cell }),
    values: rowsIn(input, 'values'),
    count,
  };
};

const object = (
  properties: Record<string, JSONSchema7>,
  required: string[],
): JSONSchema7 => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const text = (description: string): JSONSchema7 => ({
  type: 'string',
  description,
});
const whole = (description: string): JSONSchema7 => ({
  type: 'integer',
  description,
});
const list = (items: JSONSchema7, description?: string): JSONSchema7 => ({
  type: 'array',
  items,
  ...(description && { description }),
});
const ROWS = list(
  list({ type: 'string' }),
  'Rows of cells, each cell as text: numbers without separators like 1200.5, formulas in English like =SUM(B2:B9).',
);
const FILE = text('The name of the file in this chat.');

/** The AI reads, changes and makes the Word and Excel files of a chat (ADR-0033). */
@Injectable()
export class OfficeToolsService {
  private readonly logger = new Logger(OfficeToolsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attachments: AttachmentsService,
  ) {}

  /**
   * The tools of one turn, or undefined when it is not about such files: the chat has
   * none, and no question asked for one. `question` and `ids`, its files, are those of a
   * message that is not stored yet.
   */
  async forTurn(
    userId: string,
    conversationId: string,
    question?: string,
    ids?: string[],
  ): Promise<ToolSet | undefined> {
    const files = await this.attachments.officeFiles(
      userId,
      conversationId,
      ids,
    );
    if (files.length === 0) {
      const asked = await this.prisma.message.findMany({
        where: { conversationId, role: 'user', conversation: { userId } },
        orderBy: { seq: 'desc' },
        take: QUESTIONS,
        select: { searchText: true },
      });
      const texts = asked.map((m) => m.searchText);
      if (question) texts.push(normalizeSearch(question));
      if (!texts.some((t) => ASKS_FOR_FILES.test(t))) return undefined;
    }
    return this.toolsFor(userId, conversationId, files);
  }

  private toolsFor(
    userId: string,
    conversationId: string,
    files: OfficeFile[],
  ): ToolSet {
    // Which version of a file the model knows the places of. The user may change it in
    // the meantime, and blocks of Word have numbers only for who has read them.
    const known = new Map(
      files
        .filter((file) => file.format === 'xlsx')
        .map((file) => [file.id, file.newest.id]),
    );

    const find = async (input: Input, format?: OfficeFormat) => {
      const name = textIn(input, 'file').trim().toLowerCase();
      const all = await this.attachments.officeFiles(userId, conversationId);
      const file = all.find((f) => f.name.toLowerCase() === name);
      if (file && (!format || file.format === format)) return file;
      const names = all
        .filter((f) => !format || f.format === format)
        .map((f) => JSON.stringify(f.name));
      throw new ToolFailure(
        names.length > 0
          ? `there is no such file here; there are ${names.join(', ')}`
          : 'there is no such file in this chat',
      );
    };
    const contentOf = async (file: OfficeFile) => {
      const found = await this.attachments.original(userId, file.newest.id);
      if (!found) throw new ToolFailure('the file is gone');
      return found.content;
    };

    const change = async (
      input: Input,
      job:
        | { format: 'docx'; edits: WordEdit[] }
        | { format: 'xlsx'; edits: ExcelEdit[] },
      signal?: AbortSignal,
    ) => {
      const file = await find(input, job.format);
      if (known.get(file.id) !== file.newest.id) {
        throw new ToolFailure(
          'read the file with office_read first: you do not know it as it is now',
        );
      }
      const bytes = await contentOf(file);
      const written = done(
        await runFileJob('edit', { ...job, bytes }, ATTACHMENT_TEXT_MAX, {
          signal,
        }),
      );
      const { id, version } = await this.attachments.addVersion(
        userId,
        file.newest.id,
        'ai',
        written.bytes,
        written,
      );
      // The numbers of Word's blocks are others now; places in Excel can be told.
      if (job.format === 'xlsx') known.set(file.id, id);
      else known.delete(file.id);
      return resultOf(file, version, written.losses);
    };

    const create = async (
      input: Input,
      job:
        | { format: 'docx'; text: string }
        | { format: 'xlsx'; sheets: { name: string; rows: string[][] }[] },
      signal?: AbortSignal,
    ) => {
      const name = textIn(input, 'name').trim();
      if (!name) throw new ToolFailure('the file needs a name');
      const written = done(
        await runFileJob('create', job, ATTACHMENT_TEXT_MAX, { signal }),
      );
      const made = await this.attachments.addMade(
        userId,
        conversationId,
        name,
        job.format,
        written,
      );
      if (job.format === 'xlsx') known.set(made.id, made.id);
      return resultOf({ ...made, format: job.format }, 1, []);
    };

    // A model may call several at once: the second one works on what the first made.
    let writing: Promise<unknown> = Promise.resolve();
    const inTurn = <T>(write: () => Promise<T>): Promise<T> => {
      const turn = writing.then(write);
      writing = turn.catch(() => undefined);
      return turn;
    };

    const tool = (
      description: string,
      schema: JSONSchema7,
      info: ToolStepInfo,
      run: (input: Input, signal?: AbortSignal) => Promise<unknown>,
    ) =>
      dynamicTool({
        description,
        inputSchema: jsonSchema(schema),
        metadata: { ...info },
        execute: async (input, { abortSignal }) => {
          try {
            const work = () => run((input ?? {}) as Input, abortSignal);
            return await (info.access === 'read' ? work() : inTurn(work));
          } catch (error) {
            if (error instanceof ToolFailure || abortSignal?.aborted) {
              throw error;
            }
            throw this.failureOf(error);
          }
        },
      });

    return {
      office_read: tool(
        'Read a Word or Excel file of this chat as it is now. Word: its blocks (paragraphs and tables), each with the number that word_edit needs. Excel: the rows of one sheet, with formulas in braces.',
        object(
          {
            file: FILE,
            from: whole(
              'The number of the block or row to start from. Default 1.',
            ),
            sheet: text('Excel only: the sheet. Default: the first.'),
          },
          ['file'],
        ),
        infoOf('Đọc file', 'read'),
        async (input, signal) => {
          const file = await find(input);
          const { text: found } = done(
            await runFileJob(
              'look',
              {
                format: file.format,
                bytes: await contentOf(file),
                from: wholeIn(input, 'from') ?? 1,
                sheet: textIn(input, 'sheet') || undefined,
              },
              READ_CHARS,
              { signal },
            ),
          );
          known.set(file.id, file.newest.id);
          return found.slice(0, 2 * READ_CHARS);
        },
      ),
      word_edit: tool(
        'Change a Word file of this chat; the rest of it stays as it is. All numbers are those office_read gave, also when one call has several changes.',
        object(
          {
            file: FILE,
            edits: list(
              object(
                {
                  action: { type: 'string', enum: [...WORD_ACTIONS] },
                  block: whole(
                    'The number of the block; insert_after 0 is the beginning.',
                  ),
                  text: text(
                    'The new content as Markdown: # headings, **bold**, *italic*, - and 1. lists, | tables |. A table is replaced as a whole. Not for delete.',
                  ),
                },
                ['action', 'block'],
              ),
            ),
          },
          ['file', 'edits'],
        ),
        infoOf('Sửa file Word', 'write'),
        (input, signal) =>
          change(
            input,
            { format: 'docx', edits: listIn(input, 'edits').map(wordEdit) },
            signal,
          ),
      ),
      excel_edit: tool(
        'Change an Excel file of this chat. Changes are made one after the other: rows and columns move after an insert or delete, and formulas and charts move along. Formulas are worked out again.',
        object(
          {
            file: FILE,
            edits: list(
              object(
                {
                  action: { type: 'string', enum: [...EXCEL_ACTIONS] },
                  sheet: text(
                    'The name of the sheet; for add_sheet its new name.',
                  ),
                  cell: text(
                    'Like B3. set: the first cell to fill. insert and delete: a cell of the first row or column; new ones come before it.',
                  ),
                  values: ROWS,
                  count: whole('insert and delete: how many. Default 1.'),
                },
                ['action', 'sheet'],
              ),
            ),
          },
          ['file', 'edits'],
        ),
        infoOf('Sửa file Excel', 'write'),
        (input, signal) =>
          change(
            input,
            { format: 'xlsx', edits: listIn(input, 'edits').map(excelEdit) },
            signal,
          ),
      ),
      word_create: tool(
        'Make a new Word file. Write the whole content.',
        object(
          {
            name: text('The name of the file, in the language of the user.'),
            text: text(
              'The content as Markdown: # headings, **bold**, *italic*, - and 1. lists, | tables |.',
            ),
          },
          ['name', 'text'],
        ),
        infoOf('Tạo file Word', 'write'),
        (input, signal) =>
          create(
            input,
            { format: 'docx', text: textIn(input, 'text') },
            signal,
          ),
      ),
      excel_create: tool(
        'Make a new Excel file. The first row of a sheet is its head and becomes bold.',
        object(
          {
            name: text('The name of the file, in the language of the user.'),
            sheets: list(
              object({ name: text('The name of the sheet.'), rows: ROWS }, [
                'name',
                'rows',
              ]),
            ),
          },
          ['name', 'sheets'],
        ),
        infoOf('Tạo file Excel', 'write'),
        (input, signal) =>
          create(
            input,
            {
              format: 'xlsx',
              sheets: listIn(input, 'sheets').map((sheet) => ({
                name: textIn(sheet, 'name'),
                rows: rowsIn(sheet, 'rows'),
              })),
            },
            signal,
          ),
      ),
    };
  }

  /** What the model is told of an error, which never is the error itself. */
  private failureOf(error: unknown): ToolFailure {
    const { code, fields } =
      error instanceof ApiException
        ? (error.getResponse() as ApiErrorBody)
        : { code: undefined, fields: undefined };
    if (code === 'FILE_CHANGED') {
      return new ToolFailure(
        'nothing was saved: the user changed the file in the meantime. Read it again',
      );
    }
    if (fields?.['file'] === 'STORAGE_FULL') {
      return new ToolFailure(
        'nothing was saved: the storage of the user is full. They can delete files under "My files" in the settings',
      );
    }
    if (code === 'RATE_LIMITED') {
      return new ToolFailure('nothing was done: too busy, try again later');
    }
    this.logger.warn(`failed: ${code ?? (error as Error | null)?.name}`);
    return new ToolFailure('nothing was saved: the file could not be stored');
  }
}

const resultOf = (
  { id, name, format }: { id: string; name: string; format: OfficeFormat },
  version: number,
  losses: OfficeLoss[],
): DocumentResult => ({
  fileId: id,
  name,
  format,
  version,
  ...(losses.length > 0 && { losses }),
});

/** The result of a job, or the failure as the model is told it. */
function done<T extends { text: string } | WrittenFile>(
  result: T | { problem: string } | null,
): T {
  if (!result) {
    throw new ToolFailure('the file is broken, locked or too large to work on');
  }
  if ('problem' in result) {
    throw new ToolFailure(`nothing was changed: ${result.problem}`);
  }
  return result;
}
