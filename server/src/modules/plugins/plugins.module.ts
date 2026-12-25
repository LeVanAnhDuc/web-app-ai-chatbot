import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { McpClientService } from './mcp-client.service.js';
import { PackagesService } from './packages.service.js';
import { PluginToolsService } from './plugin-tools.service.js';
import { PluginsController } from './plugins.controller.js';
import { PluginsService } from './plugins.service.js';

@Module({
  imports: [AuthModule],
  controllers: [PluginsController],
  providers: [
    PluginsService,
    PluginToolsService,
    PackagesService,
    McpClientService,
  ],
  exports: [PluginToolsService],
})
export class PluginsModule {}
