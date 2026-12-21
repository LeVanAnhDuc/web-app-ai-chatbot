import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ApiException } from '../common/api-exception.js';
import { ConversationsService } from './conversations.service.js';
import type { ChatUIMessage } from './conversations.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('conversations')
@UseGuards(AccessGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get(':id')
  async read(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{
    conversation: { id: string; title: string; lastMessageAt: Date };
    messages: ChatUIMessage[];
  }> {
    // A malformed id is simply "not found" - Postgres would reject it as a uuid.
    const loaded = UUID.test(id)
      ? await this.conversations.load(userId, id)
      : null;
    if (!loaded) throw new ApiException(404, { code: 'NOT_FOUND' });
    return loaded;
  }
}
