import type { PrismaService } from '../../src/prisma/prisma.service.js';

/** Wipes all rows between tests. Extend as tables are added. */
export async function resetDb(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE "User" CASCADE');
}
