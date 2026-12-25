import type { QuotaMetric } from '@ai-chatbot/shared';
import { z } from 'zod';
import { nextUtcMidnight } from '../../usage/days.js';
import { ProviderQuotaAdapter } from './provider-quota.adapter.js';

const KEY_URL = 'https://openrouter.ai/api/v1/key';
const TIMEOUT_MS = 5_000;
const KEEP_MS = 30_000;

const keyInfo = z.object({
  data: z.object({
    free_model_daily_requests: z.object({
      used: z.number(),
      limit: z.number().nullable(),
    }),
  }),
});

/** Says only a code: the original error could hold the key or the body. */
class QuotaReadError extends Error {
  constructor(readonly code: string) {
    super(`could not read quota (${code})`);
  }
}

/** OpenRouter reports the free requests of the key itself. */
export class OpenRouterQuotaAdapter extends ProviderQuotaAdapter {
  readonly provider = 'openrouter';
  readonly editable = false;
  private kept: { until: number; metrics: Promise<QuotaMetric[]> } | null =
    null;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly fetchFn: typeof fetch,
  ) {
    super();
  }

  async read(now: Date): Promise<QuotaMetric[]> {
    if (this.kept && now.getTime() < this.kept.until) return this.kept.metrics;
    const resetsAt = nextUtcMidnight(now);
    // The promise is kept, not its result, so reads at the same time share it.
    const kept = {
      until: Math.min(now.getTime() + KEEP_MS, resetsAt.getTime()),
      metrics: this.request(now, resetsAt),
    };
    this.kept = kept;
    try {
      return await kept.metrics;
    } catch (err) {
      if (this.kept === kept) this.kept = null;
      throw err;
    }
  }

  private async request(now: Date, resetsAt: Date): Promise<QuotaMetric[]> {
    const answer = keyInfo.safeParse(await this.fetchKeyInfo());
    if (!answer.success) throw new QuotaReadError('BAD_RESPONSE');
    const { used, limit } = answer.data.data.free_model_daily_requests;
    return [
      {
        kind: 'requests',
        window: 'day',
        used,
        limit,
        source: 'provider',
        observedAt: now.toISOString(),
        resetsAt: resetsAt.toISOString(),
        editable: this.editable,
      },
    ];
  }

  private async fetchKeyInfo(): Promise<unknown> {
    // Also ends the reading of the body.
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const res = await this.fetchFn(KEY_URL, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal,
      });
      if (!res.ok) throw new QuotaReadError(`HTTP_${res.status}`);
      return await res.json();
    } catch (err) {
      if (err instanceof QuotaReadError) throw err;
      if (signal.aborted) throw new QuotaReadError('TIMEOUT');
      throw new QuotaReadError(
        err instanceof SyntaxError ? 'BAD_RESPONSE' : 'NETWORK',
      );
    }
  }
}
