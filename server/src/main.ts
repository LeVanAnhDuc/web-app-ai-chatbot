import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { applyAppConfig } from './app.config.js';
import { loadEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv(process.env);
  const app = await NestFactory.create(AppModule.forRoot(env));
  applyAppConfig(app, env);
  await app.listen(env.PORT);
}

await bootstrap();
