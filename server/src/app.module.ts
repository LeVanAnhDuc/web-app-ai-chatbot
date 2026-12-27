import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './modules/admin/admin.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { AttachmentsModule } from './modules/attachments/attachments.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { ConversationsModule } from './modules/conversations/conversations.module.js';
import { PluginsModule } from './modules/plugins/plugins.module.js';
import { VoiceModule } from './modules/voice/voice.module.js';
import { ENV } from './config/env.token.js';
import type { Env } from './config/env.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './infrastructure/database/prisma.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { QuotaModule } from './modules/quota/quota.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { SharesModule } from './modules/shares/shares.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { SkillsModule } from './modules/skills/skills.module.js';
import { UsageModule } from './modules/usage/usage.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({})
export class AppModule {
  /** The validated env is injected once, so tests can point at another DB. */
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        ThrottlerModule.forRoot([{ name: 'auth', ttl: 60_000, limit: 10 }]),
        PrismaModule,
        UsersModule,
        AuthModule,
        AdminModule,
        AiModule,
        AttachmentsModule,
        ConversationsModule,
        ChatModule,
        PluginsModule,
        ProjectsModule,
        QuotaModule,
        SearchModule,
        VoiceModule,
        SettingsModule,
        SharesModule,
        SkillsModule,
        UsageModule,
        HealthModule,
      ],
      controllers: [],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
