import { Injectable } from '@nestjs/common';
import { ModelCatalog } from '../../ai/model-catalog.service.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { nextPacificMidnight, pacificDay } from '../../usage/days.js';
import { CountedQuotaAdapter } from './counted.adapter.js';

/** Gemini starts a new day at midnight Pacific time. */
@Injectable()
export class GeminiQuotaAdapter extends CountedQuotaAdapter {
  readonly provider = 'gemini';

  // Declared here: Nest reads the parameter types of the class it creates.
  constructor(prisma: PrismaService, catalog: ModelCatalog) {
    super(prisma, catalog);
  }

  protected dayOf(now: Date): string {
    return pacificDay(now);
  }

  protected nextReset(now: Date): Date {
    return nextPacificMidnight(now);
  }
}
