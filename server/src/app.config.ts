import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { validationExceptionFactory } from './common/api-exception.js';
import { requestGuard } from './common/request-guard.middleware.js';
import type { Env } from './config/env.js';

/** Shared by main.ts and the e2e test app so both boot identically. */
export function applyAppConfig(app: INestApplication, env: Env): void {
  app.setGlobalPrefix('api');
  app.enableCors({ origin: env.CLIENT_ORIGIN, credentials: true });
  // Registered before Nest installs its body parsers (at init).
  app.use(requestGuard(env.CLIENT_ORIGIN));
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );
}
