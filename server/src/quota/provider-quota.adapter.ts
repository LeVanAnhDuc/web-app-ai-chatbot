import type { ProviderId, QuotaMetric } from '@ai-chatbot/shared';

/**
 * How much of its key's quota one provider has left (ADR-0014). A new provider
 * is one subclass, registered in quota.module.ts.
 */
export abstract class ProviderQuotaAdapter {
  abstract readonly provider: ProviderId;
  /** An admin types the limits in, because the provider does not report them. */
  abstract readonly editable: boolean;
  /**
   * Throws when the numbers cannot be had now; the error's `code` is logged. An
   * adapter limits its own time: nobody else stops a read that hangs.
   */
  abstract read(now: Date): Promise<QuotaMetric[]>;
}

/** Injection token for the list of adapters. */
export const PROVIDER_QUOTA_ADAPTERS = Symbol('PROVIDER_QUOTA_ADAPTERS');
