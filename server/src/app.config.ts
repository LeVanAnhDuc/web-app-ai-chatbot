import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { validationExceptionFactory } from './common/api-exception.js';
import type { Env } from './config/env.js';

/** Shared by main.ts and the e2e test app so both boot identically. */
export function applyAppConfig(app: INestApplication, env: Env): void {
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.enableCors({ origin: env.CLIENT_ORIGIN, credentials: true });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );
}
