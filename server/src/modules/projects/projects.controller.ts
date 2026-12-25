import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { LIST_DEFAULT } from '@ai-chatbot/shared';
import type {
  ProjectDetail,
  ProjectDocumentInfo,
  ProjectPage,
} from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { isUuid } from '../../common/validation/uuid.js';
import { ListQueryDto } from '../conversations/dto/list-query.dto.js';
import {
  CreateDocumentDto,
  CreateProjectDto,
  UpdateProjectDto,
} from './dto/project.dto.js';
import { ProjectsService } from './projects.service.js';

function notFound(): ApiException {
  return new ApiException(404, { code: 'NOT_FOUND' });
}

@Controller('projects')
@UseGuards(AccessGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(
    @CurrentUserId() userId: string,
    @Query() query: ListQueryDto,
  ): Promise<ProjectPage> {
    return this.projects.list(userId, {
      cursor: query.cursor,
      limit: query.limit === undefined ? LIST_DEFAULT : Number(query.limit),
    });
  }

  @Post()
  async create(
    @CurrentUserId() userId: string,
    @Body() { name, description }: CreateProjectDto,
  ): Promise<{ project: ProjectDetail }> {
    return {
      project: await this.projects.create(userId, { name, description }),
    };
  }

  @Get(':id')
  async read(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<{ project: ProjectDetail }> {
    const project = isUuid(id) ? await this.projects.read(userId, id) : null;
    if (!project) throw notFound();
    return { project };
  }

  @Patch(':id')
  async update(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: UpdateProjectDto,
  ): Promise<{ project: ProjectDetail }> {
    const {
      name,
      description,
      instructions,
      useAccountInstructions,
      defaultModelId,
    } = body;
    const project = isUuid(id)
      ? await this.projects.update(userId, id, {
          name,
          description,
          instructions,
          useAccountInstructions,
          defaultModelId,
        })
      : null;
    if (!project) throw notFound();
    return { project };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    if (!isUuid(id) || !(await this.projects.remove(userId, id))) {
      throw notFound();
    }
  }

  @Post(':id/documents')
  async addDocument(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() { name, content }: CreateDocumentDto,
  ): Promise<{ document: ProjectDocumentInfo }> {
    const document = isUuid(id)
      ? await this.projects.addDocument(userId, id, { name, content })
      : null;
    if (!document) throw notFound();
    return { document };
  }

  @Delete(':id/documents/:docId')
  @HttpCode(204)
  async removeDocument(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Param('docId') docId: string,
  ): Promise<void> {
    const removed =
      isUuid(id) && isUuid(docId)
        ? await this.projects.removeDocument(userId, id, docId)
        : false;
    if (!removed) throw notFound();
  }
}
