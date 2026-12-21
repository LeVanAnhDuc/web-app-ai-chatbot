import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { ENV } from './config/env.token.js';
import type { Env } from './config/env.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { UsersModule } from './users/users.module.js';

@Module({})
export class AppModule {
  /** The validated env is injected once, so tests can point at another DB. */
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [PrismaModule, UsersModule],
      controllers: [HealthController],
      providers: [{ provide: ENV, useValue: env }],
      exports: [ENV],
    };
  }
}
