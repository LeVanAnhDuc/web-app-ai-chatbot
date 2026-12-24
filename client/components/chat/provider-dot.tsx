import type { ProviderId } from '@ai-chatbot/shared';
import { cn } from '@/lib/utils';

// Static class strings so Tailwind sees them; the colours are --color-provider-* in globals.css.
const DOT_CLASS: Record<ProviderId, string> = {
  gemini: 'bg-provider-gemini',
  groq: 'bg-provider-groq',
  openrouter: 'bg-provider-openrouter',
};

/**
 * Decorative: the provider name is always written next to it. The server may know a provider
 * before this client does; that one gets a neutral dot.
 */
export function ProviderDot({ provider, className }: { provider: ProviderId; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-provider={provider}
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        DOT_CLASS[provider] ?? 'bg-muted-foreground',
        className,
      )}
    />
  );
}
