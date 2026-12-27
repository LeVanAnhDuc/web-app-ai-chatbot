import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SharedController } from './shared.controller.js';
import { SharesController } from './shares.controller.js';
import { SharesService } from './shares.service.js';

@Module({
  imports: [AiModule, AuthModule, ConversationsModule],
  controllers: [SharesController, SharedController],
  providers: [SharesService],
})
export class SharesModule {}
