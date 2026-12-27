import { Controller, Get, UseGuards } from '@nestjs/common';
import type { ModelInfo, VoiceInfo } from '@ai-chatbot/shared';
import { AccessGuard } from '../auth/access.guard.js';
import { VoiceService } from '../voice/voice.service.js';
import { ModelCatalog } from './model-catalog.service.js';

@Controller('models')
@UseGuards(AccessGuard)
export class ModelsController {
  constructor(
    private readonly catalog: ModelCatalog,
    private readonly voice: VoiceService,
  ) {}

  @Get()
  list(): { models: ModelInfo[]; voice: VoiceInfo } {
    return { models: this.catalog.available(), voice: this.voice.info() };
  }
}
