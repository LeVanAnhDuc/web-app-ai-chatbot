import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { LIST_DEFAULT } from '@ai-chatbot/shared';
import type { ConversationPage, ConversationSummary } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ApiException } from '../common/api-exception.js';
import { ConversationsService } from './conversations.service.js';
import type { ChatUIMessage } from './conversations.service.js';
import { ListQueryDto } from './dto/list-query.dto.js';
import { RenameDto, cleanTitle } from './dto/rename.dto.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed id is simply "not found" - Postgres would reject it as a uuid. */
function notFound(): ApiException {
  return new ApiException(404, { code: 'NOT_FOUND' });
}

@Controller('conversations')
@UseGuards(AccessGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(
    @CurrentUserId() userId: string,
    @Query() query: ListQueryDto,
  ): Promise<ConversationPage> {
    return this.conversations.list(userId, {
      cursor: query.cursor,
      limit: query.limit === undefined ? LIST_DEFAULT : Number(query.limit),
    });
  }

  @Get(':id')
  async read(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{
    conversation: { id: string; title: string; lastMessageAt: Date };
    messages: ChatUIMessage[];
  }> {
    const loaded = UUID.test(id)
      ? await this.conversations.load(userId, id)
      : null;
    if (!loaded) throw notFound();
    return loaded;
  }

  @Patch(':id')
  async rename(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: RenameDto,
  ): Promise<{ conversation: ConversationSummary }> {
    const conversation = UUID.test(id)
      ? await this.conversations.rename(userId, id, cleanTitle(body.title))
      : null;
    if (!conversation) throw notFound();
    return { conversation };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    const removed = UUID.test(id)
      ? await this.conversations.remove(userId, id)
      : false;
    if (!removed) throw notFound();
  }
}
