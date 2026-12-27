import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import type { PageEdit } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { PageEditDto } from './dto/page-edit.dto.js';
import { PageEditsService } from './page-edits.service.js';

@Controller('conversations/:id/page-edits')
@UseGuards(AccessGuard)
export class PageEditsController {
  constructor(private readonly edits: PageEditsService) {}

  @Get()
  async list(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{ edits: PageEdit[] }> {
    const edits = isUuid(id) ? await this.edits.listOwned(userId, id) : null;
    if (!edits) throw new ApiException(404, { code: 'NOT_FOUND' });
    return { edits };
  }

  @Post()
  async create(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: PageEditDto,
  ): Promise<{ edit: PageEdit }> {
    const edit = isUuid(id) ? await this.edits.create(userId, id, body) : null;
    if (!edit) throw new ApiException(404, { code: 'NOT_FOUND' });
    return { edit };
  }
}
