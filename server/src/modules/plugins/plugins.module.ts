import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { McpClientService } from './mcp-client.service.js';
import { PackagesService } from './packages.service.js';
import { PluginsController } from './plugins.controller.js';
import { PluginsService } from './plugins.service.js';

@Module({
  imports: [AuthModule],
  controllers: [PluginsController],
  providers: [PluginsService, PackagesService, McpClientService],
  exports: [PluginsService, PackagesService, McpClientService],
})
export class PluginsModule {}
