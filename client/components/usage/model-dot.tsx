import type { ProviderId } from '@ai-chatbot/shared';
import { providerColor } from '@/components/chat/provider-dot';
import { cn } from '@/lib/utils';

/** Decorative: the model's name is always written next to it. */
export function ModelDot({ provider }: { provider: ProviderId | null }) {
  return (
    <span
      aria-hidden="true"
      className={cn('size-2.5 shrink-0 rounded-full', providerColor(provider))}
    />
  );
}
