import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { ShareInfo } from '@ai-chatbot/shared';
import { notFound } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { UserThrottlerGuard } from '../auth/user-throttler.guard.js';
import { ShareDto } from './dto.js';
import { SharesService } from './shares.service.js';

/** The links of the signed-in account. */
@Controller()
@UseGuards(AccessGuard)
export class SharesController {
  constructor(private readonly shares: SharesService) {}

  @Get('shares')
  async all(@CurrentUserId() userId: string): Promise<{ items: ShareInfo[] }> {
    return { items: await this.shares.list(userId) };
  }

  @Get('conversations/:id/shares')
  async ofConversation(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{ items: ShareInfo[] }> {
    return { items: isUuid(id) ? await this.shares.list(userId, id) : [] };
  }

  @Post('conversations/:id/shares')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ auth: { limit: 30, ttl: 60_000 } })
  async share(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: ShareDto,
  ): Promise<ShareInfo> {
    const share = isUuid(id) ? await this.shares.share(userId, id, body) : null;
    if (!share) throw notFound();
    return share;
  }

  @Delete('shares/:id')
  @HttpCode(204)
  async turnOff(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    if (!isUuid(id) || !(await this.shares.turnOff(userId, id))) {
      throw notFound();
    }
  }
}
