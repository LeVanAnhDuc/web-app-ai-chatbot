import type { ProviderId } from '@ai-chatbot/shared';
import { cn } from '@/libs/utils';

// Static class strings so Tailwind sees them; the colours are --color-provider-* in globals.css.
const DOT_CLASS: Record<ProviderId, string> = {
  gemini: 'bg-provider-gemini',
  groq: 'bg-provider-groq',
  openrouter: 'bg-provider-openrouter',
  cloudflare: 'bg-provider-cloudflare',
  vaaya: 'bg-provider-vaaya',
};

/**
 * Background class of a provider's colour; muted when there is none, or when the server knows a
 * provider before this client does.
 */
export function providerColor(provider: ProviderId | null): string {
  return (provider && DOT_CLASS[provider]) ?? 'bg-muted-foreground';
}

/**
 * Background classes of each model in a chart: the provider's colour, and for its second and
 * third model a lighter and a darker one, so that they can be told apart.
 */
export function modelColors(
  models: { modelId: string; provider: ProviderId | null }[],
): (modelId: string) => string {
  const seen = new Map<ProviderId | null, number>();
  const colors = new Map<string, string>();
  for (const { modelId, provider } of models) {
    const nth = seen.get(provider) ?? 0;
    seen.set(provider, nth + 1);
    colors.set(modelId, cn(providerColor(provider), ['', 'shade-light', 'shade-dark'][nth % 3]));
  }
  return (modelId) => colors.get(modelId) ?? providerColor(null);
}

/** Decorative: the provider name is always written next to it. */
export function ProviderDot({ provider, className }: { provider: ProviderId; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-provider={provider}
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        providerColor(provider),
        className,
      )}
    />
  );
}
