import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ATTACHMENT_BYTES_MAX } from '@ai-chatbot/shared';
import type {
  AttachmentInfo,
  FileVersion,
  FileVersions,
} from '@ai-chatbot/shared';
import {
  ApiException,
  notFound,
} from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { UserThrottlerGuard } from '../auth/user-throttler.guard.js';
import { AttachmentsService } from './attachments.service.js';
import { refused } from './read-upload.js';

/** Those of one message, and a few that replace one that was taken off. */
const UPLOADS_AT_ONCE = 6;

@Controller('attachments')
@UseGuards(AccessGuard)
export class AttachmentsController {
  /** Uploads that run now, per account: each holds its file in memory. */
  private readonly uploading = new Map<string, number>();

  constructor(private readonly attachments: AttachmentsService) {}

  /**
   * One file as the whole body, `application/octet-stream` (ADR-0027), its name in
   * `X-File-Name` as `encodeURIComponent` writes it: a name in the address would end
   * up in logs.
   */
  @Post()
  @UseGuards(UserThrottlerGuard)
  @Throttle({ auth: { limit: 40, ttl: 60_000 } })
  async upload(
    @CurrentUserId() userId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AttachmentInfo> {
    return this.oneOfFew(userId, req, res, (body, signal) =>
      this.attachments.create(userId, nameOf(req), body, signal),
    );
  }

  /** What the user made of a Word or Excel file: `id` is the version it was made from. */
  @Post(':id/versions')
  @UseGuards(UserThrottlerGuard)
  @Throttle({ auth: { limit: 40, ttl: 60_000 } })
  async saveVersion(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<FileVersion> {
    if (!isUuid(id)) throw notFound();
    return this.oneOfFew(userId, req, res, (body, signal) =>
      this.attachments.saveEdited(userId, id, body, signal),
    );
  }

  @Get(':id/versions')
  async versions(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<FileVersions> {
    const found = isUuid(id)
      ? await this.attachments.versions(userId, id)
      : null;
    if (!found) throw notFound();
    return found;
  }

  private async oneOfFew<T>(
    userId: string,
    req: Request,
    res: Response,
    use: (body: Buffer, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const now = this.uploading.get(userId) ?? 0;
    if (now >= UPLOADS_AT_ONCE) {
      throw new ApiException(429, { code: 'RATE_LIMITED' });
    }
    this.uploading.set(userId, now + 1);
    const gone = new AbortController();
    res.once('close', () => gone.abort());
    try {
      return await use(await bodyOf(req), gone.signal);
    } finally {
      const left = this.uploading.get(userId)! - 1;
      if (left > 0) this.uploading.set(userId, left);
      else this.uploading.delete(userId);
    }
  }

  @Get(':id/content')
  async content(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = isUuid(id)
      ? await this.attachments.original(userId, id)
      : null;
    if (!file) throw notFound();
    res
      .set({
        'Content-Type': file.mediaType,
        // The app reads it by `fetch`; opened as a page it would run here.
        'Content-Disposition': 'attachment',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        // It never changes, and only its owner may have it.
        'Cache-Control': 'private, max-age=86400, immutable',
        Vary: 'Cookie',
      })
      .end(file.content);
  }

  @Get(':id/text')
  async text(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{ text: string }> {
    const text = isUuid(id) ? await this.attachments.text(userId, id) : null;
    if (text === null) throw notFound();
    return { text };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    if (isUuid(id)) await this.attachments.removeUnsent(userId, id);
  }
}

function nameOf(req: Request): string {
  const header = req.headers['x-file-name'];
  try {
    return decodeURIComponent(typeof header === 'string' ? header : '');
  } catch {
    return '';
  }
}

/**
 * One that is too large is read to its end, up to a point: a browser that is answered
 * while it still sends sees a broken connection, not the answer.
 */
async function bodyOf(req: Request): Promise<Buffer> {
  let chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 3 * ATTACHMENT_BYTES_MAX) break;
    if (size > ATTACHMENT_BYTES_MAX) chunks = [];
    else chunks.push(chunk);
  }
  if (size > ATTACHMENT_BYTES_MAX) throw refused('FILE_TOO_LARGE');
  return Buffer.concat(chunks);
}
