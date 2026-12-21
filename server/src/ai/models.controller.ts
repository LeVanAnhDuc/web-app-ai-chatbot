import { Controller, Get, UseGuards } from '@nestjs/common';
import type { ModelInfo } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { ModelCatalog } from './model-catalog.service.js';

@Controller('models')
@UseGuards(AccessGuard)
export class ModelsController {
  constructor(private readonly catalog: ModelCatalog) {}

  @Get()
  list(): { models: ModelInfo[] } {
    return { models: this.catalog.available() };
  }
}
