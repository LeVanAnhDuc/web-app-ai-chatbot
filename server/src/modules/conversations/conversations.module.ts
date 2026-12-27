import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { PageEditsController } from './page-edits.controller.js';
import { PageEditsService } from './page-edits.service.js';

@Module({
  imports: [AuthModule, ProjectsModule],
  controllers: [ConversationsController, PageEditsController],
  providers: [ConversationsService, PageEditsService],
  // Task 4's chat module persists through this service.
  exports: [ConversationsService, PageEditsService],
})
export class ConversationsModule {}
