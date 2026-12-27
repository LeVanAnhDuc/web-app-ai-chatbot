import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { LIST_DEFAULT } from '@ai-chatbot/shared';
import type { StoredFilePage } from '@ai-chatbot/shared';
import { notFound } from '../../common/exceptions/api-exception.js';
import { ListQueryDto } from '../conversations/dto/list-query.dto.js';
import { isUuid } from '../../common/validation/uuid.js';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { AttachmentsService } from './attachments.service.js';

/** The files the account has sent, wherever they are. */
@Controller('files')
@UseGuards(AccessGuard)
export class FilesController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Get()
  list(
    @CurrentUserId() userId: string,
    @Query() { cursor, limit }: ListQueryDto,
  ): Promise<StoredFilePage> {
    return this.attachments.list(userId, {
      cursor,
      limit: limit === undefined ? LIST_DEFAULT : Number(limit),
    });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    if (!isUuid(id) || !(await this.attachments.removeSent(userId, id))) {
      throw notFound();
    }
  }
}
