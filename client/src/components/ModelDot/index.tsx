import type { ProviderId } from '@ai-chatbot/shared';
import { providerColor } from '@/components/ProviderDot';
import { cn } from '@/libs/utils';

/** Decorative: the model's name is always written next to it. */
export function ModelDot({ provider }: { provider: ProviderId | null }) {
  return (
    <span
      aria-hidden="true"
      className={cn('size-2.5 shrink-0 rounded-full', providerColor(provider))}
    />
  );
}
