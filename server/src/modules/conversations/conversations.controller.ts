import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { LIST_DEFAULT, MESSAGES_PAGE } from '@ai-chatbot/shared';
import type {
  ConversationPage,
  ConversationSummary,
  ProjectRef,
} from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { ProjectsService } from '../projects/projects.service.js';
import { ConversationsService } from './conversations.service.js';
import type { LoadedPage, MessagePage } from './conversations.service.js';
import { ConversationPluginDto } from './dto/conversation-plugin.dto.js';
import { ConversationsQueryDto } from './dto/list-query.dto.js';
import { MessagesQueryDto, ReadQueryDto } from './dto/messages-query.dto.js';
import { PickDto } from './dto/pick.dto.js';
import { RenameDto, cleanTitle } from './dto/rename.dto.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed id is simply "not found" - Postgres would reject it as a uuid. */
function notFound(): ApiException {
  return new ApiException(404, { code: 'NOT_FOUND' });
}

@Controller('conversations')
@UseGuards(AccessGuard)
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly projects: ProjectsService,
  ) {}

  /** Those outside every project, or those of `projectId`. */
  @Get()
  async list(
    @CurrentUserId() userId: string,
    @Query() { projectId, ...query }: ConversationsQueryDto,
  ): Promise<ConversationPage> {
    if (projectId !== undefined) {
      if (
        !isUuid(projectId) ||
        !(await this.projects.findOwned(userId, projectId))
      ) {
        throw notFound();
      }
    }
    return this.conversations.list(userId, {
      cursor: query.cursor,
      limit: query.limit === undefined ? LIST_DEFAULT : Number(query.limit),
      projectId,
    });
  }

  @Get(':id')
  async read(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Query() query: ReadQueryDto,
  ): Promise<
    LoadedPage & {
      aroundFound?: boolean;
      project: ProjectRef | null;
      pluginsOff: string[];
      webSearch: boolean;
    }
  > {
    if (!UUID.test(id)) throw notFound();
    const loaded = query.around
      ? await this.conversations.loadAround(userId, id, query.around)
      : await this.conversations.loadPage(userId, id, { limit: MESSAGES_PAGE });
    const project = loaded && (await this.conversations.projectOf(id));
    if (!loaded || project === undefined) throw notFound();
    const [pluginsOff, webSearch] = await Promise.all([
      this.conversations.pluginsOff(id),
      this.conversations.webSearchOf(userId, id),
    ]);
    return { ...loaded, project, pluginsOff, webSearch };
  }

  @Get(':id/messages')
  async messages(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Query() query: MessagesQueryDto,
  ): Promise<MessagePage> {
    if (!UUID.test(id)) throw notFound();
    const loaded = await this.conversations.loadPage(userId, id, {
      cursor: query.cursor,
      limit: query.limit === undefined ? MESSAGES_PAGE : Number(query.limit),
    });
    if (!loaded) throw notFound();
    return { messages: loaded.messages, olderCursor: loaded.olderCursor };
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

  /** Goes on with one of two compared answers; picking the same one again is fine. */
  @Post(':id/compare/:compareId/pick')
  @HttpCode(200)
  async pick(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('compareId') compareId: string,
    @Body() { messageId }: PickDto,
  ): Promise<{ messageId: string }> {
    if (!UUID.test(id) || !UUID.test(compareId)) throw notFound();
    const outcome = await this.conversations.pickAnswer(
      userId,
      id,
      compareId,
      messageId,
    );
    if (outcome === null) throw notFound();
    if (outcome === 'not-pickable') {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { messageId: 'REQUIRED' },
      });
    }
    if (outcome === 'taken') {
      throw new ApiException(409, { code: 'CONVERSATION_CHANGED' });
    }
    return { messageId };
  }

  /** Switches one of the user's apps on or off in this conversation only. */
  @Put(':id/plugins/:pluginId')
  @HttpCode(204)
  async setPlugin(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('pluginId') pluginId: string,
    @Body() { enabled }: ConversationPluginDto,
  ): Promise<void> {
    const found =
      isUuid(id) &&
      isUuid(pluginId) &&
      (await this.conversations.setPlugin(userId, id, pluginId, enabled));
    if (!found) throw notFound();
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
