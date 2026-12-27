import { Module } from '@nestjs/common';
import { ENV } from '../../config/env.token.js';
import type { Env } from '../../config/env.js';
import { AuthModule } from '../auth/auth.module.js';
import { McpClientService } from './mcp-client.service.js';
import { PackagesService } from './packages.service.js';
import { PluginAuthService } from './plugin-auth.service.js';
import { PluginToolsService } from './plugin-tools.service.js';
import { PluginsController } from './plugins.controller.js';
import { PluginsService } from './plugins.service.js';
import { SecretBox } from './secret-box.js';

@Module({
  imports: [AuthModule],
  controllers: [PluginsController],
  providers: [
    PluginsService,
    PluginAuthService,
    PluginToolsService,
    PackagesService,
    McpClientService,
    {
      provide: SecretBox,
      inject: [ENV],
      useFactory: (env: Env) =>
        new SecretBox(Buffer.from(env.CREDENTIALS_KEY, 'base64')),
    },
  ],
  exports: [PluginsService, PluginToolsService, McpClientService],
})
export class PluginsModule {}
