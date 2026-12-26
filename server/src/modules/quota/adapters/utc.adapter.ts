import type { ProviderId } from '@ai-chatbot/shared';
import type { ModelCatalog } from '../../ai/model-catalog.service.js';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { nextUtcMidnight, utcDay } from '../../usage/days.js';
import { CountedQuotaAdapter } from './counted.adapter.js';

/**
 * Counts on the UTC day. Workers AI starts a new day then; its own unit, the neuron, is
 * not shown. Groq gives requests back bit by bit, and Vaaya does not say when, so for
 * those two the reset is only the one of our count.
 */
export class UtcQuotaAdapter extends CountedQuotaAdapter {
  constructor(
    readonly provider: ProviderId,
    prisma: PrismaService,
    catalog: ModelCatalog,
  ) {
    super(prisma, catalog);
  }

  protected dayOf(now: Date): string {
    return utcDay(now);
  }

  protected nextReset(now: Date): Date {
    return nextUtcMidnight(now);
  }
}
