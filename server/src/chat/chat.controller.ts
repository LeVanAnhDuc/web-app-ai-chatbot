import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ChatRequestDto } from './chat-request.dto.js';
import { ChatService } from './chat.service.js';

@Controller()
export class ChatController {
  constructor(private readonly chat: ChatService) {}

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
}
