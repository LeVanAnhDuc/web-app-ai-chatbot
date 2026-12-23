import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';

@Module({
  imports: [AuthModule, ProjectsModule],
  controllers: [ConversationsController],
  providers: [ConversationsService],
  // Task 4's chat module persists through this service.
  exports: [ConversationsService],
})
export class ConversationsModule {}
