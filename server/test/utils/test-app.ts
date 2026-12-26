import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../../src/app.module.js';
import { applyAppConfig } from '../../src/app.config.js';
import { loadEnv } from '../../src/config/env.js';

export { applyAppConfig };

/**
 * Boots the app exactly like main.ts, against DATABASE_URL_TEST.
 * Provider keys are blanked (a dev `.env` may hold real ones, and tests must
 * never reach a real provider); pass `envOverrides` to set fake ones.
 */
export async function createTestApp(
  envOverrides: Record<string, string | undefined> = {},
): Promise<INestApplication> {
  const env = loadEnv({
    ...process.env,
    GEMINI_API_KEY: undefined,
    OPENROUTER_API_KEY: undefined,
    GROQ_API_KEY: undefined,
    VAAYA_API_KEY: undefined,
    CLOUDFLARE_ACCOUNT_ID: undefined,
    CLOUDFLARE_API_TOKEN: undefined,
    EXA_API_KEY: undefined,
    // Fixed, so that what one app of a test sealed the next one can read.
    CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
    ...envOverrides,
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
