import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/filters/api-exception.filter.js';
import { validationExceptionFactory } from './common/exceptions/api-exception.js';
import { requestGuard } from './common/middleware/request-guard.middleware.js';
import type { Env } from './config/env.js';

/** A message of MESSAGE_MAX characters plus REMOVES_MAX ids, once in `removes` and once in `versions`. */
const JSON_LIMIT = '1mb';

/** Shared by main.ts and the e2e test app so both boot identically. */
export function applyAppConfig(app: INestApplication, env: Env): void {
  app.setGlobalPrefix('api');
  app.enableCors({ origin: env.CLIENT_ORIGIN, credentials: true });
  // Registered before the body parsers.
  app.use(requestGuard(env.CLIENT_ORIGIN));
  app.use(cookieParser());
  (app as NestExpressApplication).useBodyParser('json', { limit: JSON_LIMIT });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );
}
