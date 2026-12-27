import { Controller, Get, Param, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type { SharedContent } from '@ai-chatbot/shared';
import { notFound } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { SharesService } from './shares.service.js';

/**
 * What a link shows, to anyone and without a session: the only part of the API that gives
 * out content of an account like that. Nothing is cached, so a link that is turned off is
 * off at once.
 */
@Controller('shared')
@UseGuards(ThrottlerGuard)
@Throttle({ auth: { limit: 240, ttl: 60_000 } })
export class SharedController {
  constructor(private readonly shares: SharesService) {}

  @Get(':token')
  async open(
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SharedContent> {
    res.set('Cache-Control', 'no-store');
    const content = await this.shares.open(token);
    if (!content) throw notFound();
    return content;
  }

  @Get(':token/files/:id')
  async file(
    @Param('token') token: string,
    @Param('id') id: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = isUuid(id) ? await this.shares.file(token, id) : null;
    if (!file) throw notFound();
    res
      .set({
        'Content-Type': file.mediaType,
        'Content-Disposition': 'attachment',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'no-store',
      })
      .end(file.content);
  }
}
