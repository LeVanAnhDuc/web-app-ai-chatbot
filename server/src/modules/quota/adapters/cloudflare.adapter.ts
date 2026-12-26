import { Injectable } from '@nestjs/common';
import { ModelCatalog } from '../../ai/model-catalog.service.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { nextUtcMidnight, utcDay } from '../../usage/days.js';
import { CountedQuotaAdapter } from './counted.adapter.js';

/** Workers AI starts a new day at 00:00 UTC. Its own unit, the neuron, is not shown. */
@Injectable()
export class CloudflareQuotaAdapter extends CountedQuotaAdapter {
  readonly provider = 'cloudflare';

  // Declared here: Nest reads the parameter types of the class it creates.
  constructor(prisma: PrismaService, catalog: ModelCatalog) {
    super(prisma, catalog);
  }

  protected dayOf(now: Date): string {
    return utcDay(now);
  }

  protected nextReset(now: Date): Date {
    return nextUtcMidnight(now);
  }
}
