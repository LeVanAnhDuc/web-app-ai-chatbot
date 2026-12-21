import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../../src/app.module.js';
import { applyAppConfig } from '../../src/app.config.js';
import { loadEnv } from '../../src/config/env.js';

export { applyAppConfig };

/** Boots the app exactly like main.ts, against DATABASE_URL_TEST. */
export async function createTestApp(): Promise<INestApplication> {
  const env = loadEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: process.env.DATABASE_URL_TEST,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(env)],
  }).compile();
  const app = moduleRef.createNestApplication();
  applyAppConfig(app, env);
  await app.init();
  return app;
}
