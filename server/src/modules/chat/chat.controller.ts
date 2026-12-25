import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ChatRequestDto } from './dto/chat-request.dto.js';
import { ChatService } from './chat.service.js';
import { CompareRequestDto } from './dto/compare-request.dto.js';
import { CompareService } from './compare.service.js';

@Controller()
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly comparison: CompareService,
  ) {}

  /** Streams a UI message stream (SSE); errors before the stream are JSON. */
  @Post('chat')
  @UseGuards(AccessGuard)
  async handle(
    @CurrentUserId() userId: string,
    @Body() body: ChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.chat.handle(userId, body, res);
  }

  /** Streams `CompareEvent`s (SSE); errors before the stream are JSON. */
  @Post('chat/compare')
  @UseGuards(AccessGuard)
  async compare(
    @CurrentUserId() userId: string,
    @Body() body: CompareRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    await this.comparison.handle(userId, body, res);
  }
}
