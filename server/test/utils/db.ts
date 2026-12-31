import type { PrismaService } from '../../src/infrastructure/database/prisma.service.js';
import { assertSafeTestDatabase } from './test-database.js';

/** Wipes all rows between tests. Extend as tables are added. */
export async function resetDb(prisma: PrismaService): Promise<void> {
  assertSafeTestDatabase(
    process.env.DATABASE_URL_TEST,
    process.env.DATABASE_URL,
  );
  // Conversation and Message cascade from User (FK onDelete: Cascade chain).
  // The others have no relation to User, so nothing cascades to them.
  await prisma.$executeRawUnsafe(
    'TRUNCATE "User", "ModelLimit", "ProviderLimit", "ProviderUsageDaily", "DisabledModel" CASCADE',
  );
}
