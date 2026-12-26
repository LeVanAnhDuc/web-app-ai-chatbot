import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { AiModule } from '../ai/ai.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PluginsModule } from '../plugins/plugins.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SkillsModule } from '../skills/skills.module.js';
import { UsageModule } from '../usage/usage.module.js';
import { UsersModule } from '../users/users.module.js';
import { WebModule } from '../web/web.module.js';
import { AnswerService } from './answer.service.js';
import { ChatApprovalService } from './chat-approval.service.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { CompareService } from './compare.service.js';
import { FailedModels } from './failed-models.js';

@Module({
  imports: [
    AuthModule,
    AiModule,
    AttachmentsModule,
    ConversationsModule,
    PluginsModule,
    ProjectsModule,
    SkillsModule,
    UsageModule,
    UsersModule,
    WebModule,
  ],
  controllers: [ChatController],
  providers: [
    FailedModels,
    AnswerService,
    ChatService,
    ChatApprovalService,
    CompareService,
  ],
})
export class ChatModule {}
