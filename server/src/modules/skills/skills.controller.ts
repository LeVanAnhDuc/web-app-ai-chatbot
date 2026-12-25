import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { Skill } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { CurrentUserId } from '../auth/current-user.decorator.js';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { CreateSkillDto, UpdateSkillDto } from './dto/skill.dto.js';
import { SkillsService } from './skills.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound(): ApiException {
  return new ApiException(404, { code: 'NOT_FOUND' });
}

@Controller('skills')
@UseGuards(AccessGuard)
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  @Get()
  async list(@CurrentUserId() userId: string): Promise<{ skills: Skill[] }> {
    return { skills: await this.skills.list(userId) };
  }

  @Post()
  async create(
    @CurrentUserId() userId: string,
    @Body() body: CreateSkillDto,
  ): Promise<{ skill: Skill }> {
    const { name, description, instructions } = body;
    return {
      skill: await this.skills.create(userId, {
        name,
        description,
        instructions,
      }),
    };
  }

  @Patch(':id')
  async update(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() body: UpdateSkillDto,
  ): Promise<{ skill: Skill }> {
    const { name, description, instructions } = body;
    const skill = UUID.test(id)
      ? await this.skills.update(userId, id, {
          name,
          description,
          instructions,
        })
      : null;
    if (!skill) throw notFound();
    return { skill };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ): Promise<void> {
    const removed = UUID.test(id)
      ? await this.skills.remove(userId, id)
      : false;
    if (!removed) throw notFound();
  }
}
