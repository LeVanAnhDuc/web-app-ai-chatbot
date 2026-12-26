import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PluginsModule } from '../plugins/plugins.module.js';
import { WebToolsService } from './web-tools.service.js';

@Module({
  imports: [ConversationsModule, PluginsModule],
  providers: [WebToolsService],
  exports: [WebToolsService],
})
export class WebModule {}
