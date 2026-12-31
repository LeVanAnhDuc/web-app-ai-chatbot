import { Controller, Get, UseGuards } from '@nestjs/common';
import type { ModelList } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { ModelSwitchesService } from './model-switches.service.js';

@Controller('models')
@UseGuards(AccessGuard)
export class ModelsController {
  constructor(private readonly switches: ModelSwitchesService) {}

  @Get()
  list(): Promise<ModelList> {
    return this.switches.list();
  }
}
