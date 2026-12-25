import { Controller, Get, UseGuards } from '@nestjs/common';
import type { UsageHistory, UsageToday } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { UsageService } from './usage.service.js';

@Controller('usage')
@UseGuards(AccessGuard)
export class UsageController {
  constructor(private readonly usage: UsageService) {}

  @Get('today')
  today(@CurrentUserId() userId: string): Promise<UsageToday> {
    return this.usage.today(userId, new Date());
  }

  @Get('history')
  history(@CurrentUserId() userId: string): Promise<UsageHistory> {
    return this.usage.history(userId, new Date());
  }
}
