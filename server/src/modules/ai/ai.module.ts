import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ModelCatalog } from './model-catalog.service.js';
import { ModelSwitchesService } from './model-switches.service.js';
import { ModelsController } from './models.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [ModelsController],
  providers: [ModelCatalog, ModelSwitchesService],
  exports: [ModelCatalog, ModelSwitchesService],
})
export class AiModule {}
