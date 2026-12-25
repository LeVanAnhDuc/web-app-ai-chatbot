import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PluginsModule } from '../plugins/plugins.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SkillsModule } from '../skills/skills.module.js';
import { UsageModule } from '../usage/usage.module.js';
import { UsersModule } from '../users/users.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { CompareService } from './compare.service.js';

@Module({
  imports: [
    AuthModule,
    AiModule,
    ConversationsModule,
    PluginsModule,
    ProjectsModule,
    SkillsModule,
    UsageModule,
    UsersModule,
  ],
  controllers: [ChatController],
  providers: [ChatService, CompareService],
})
export class ChatModule {}
