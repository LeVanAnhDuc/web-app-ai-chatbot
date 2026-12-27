import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { VoiceModule } from '../voice/voice.module.js';
import { ModelCatalog } from './model-catalog.service.js';
import { ModelsController } from './models.controller.js';

@Module({
  imports: [AuthModule, VoiceModule],
  controllers: [ModelsController],
  providers: [ModelCatalog],
  // Task 4's chat module streams through the catalog.
  exports: [ModelCatalog],
})
export class AiModule {}
