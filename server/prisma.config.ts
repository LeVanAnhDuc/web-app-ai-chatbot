import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` (postinstall) must work on a fresh clone with no .env,
  // so a missing URL is not an error here - migrate commands fail on it instead.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
