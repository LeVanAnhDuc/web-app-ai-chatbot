'use client';

import { useId } from 'react';
import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useTranslations } from 'next-intl';
import type { ModelInfo, ModelUsage, ProviderId } from '@ai-chatbot/shared';
import { formatCount } from '@/libs/formatCount';
import { quotaResetTime } from '@/libs/formatTime';
import { cn } from '@/libs/utils';
import { isRateLimited } from '@/libs/rateLimitedModels';
import { leftOf } from '@/hooks/useUsage';
import { ProviderDot } from '@/components/ProviderDot';
import { Tag } from '@/components/Tag';
import { Tooltip } from '@/components/ui/tooltip';

interface ModelPickerProps {
  models: ModelInfo[];
  value: ModelInfo | null;
  onChange: (id: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Said before the model name; also makes it one of two pickers, compact in a narrow container. */
  label?: string;
  /** Today's usage, to say what is left of the models that have a limit. */
  usage?: ModelUsage[];
}

function groupByProvider(models: ModelInfo[]): [ProviderId, ModelInfo[]][] {
  const groups = new Map<ProviderId, ModelInfo[]>();
  for (const m of models) {
    const list = groups.get(m.provider);
    if (list) list.push(m);
    else groups.set(m.provider, [m]);
  }
  return [...groups];
}

// Radix DropdownMenu radio group: arrows / Enter / Escape / focus return and the
// menu*/aria-checked semantics come from Radix. Rate-limited models stay selectable (FR-05).
export function ModelPicker({
  models,
  value,
  onChange,
  open,
  onOpenChange,
  label,
  usage,
}: ModelPickerProps) {
  const t = useTranslations();
  const baseId = useId();
  const empty = models.length === 0;
  /** Tokens left today; null without a limit, or when that is not known. */
  const leftToday = (id: string) => {
    const today = usage?.find((u) => u.modelId === id);
    return today ? leftOf(today) : null;
  };

  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger
        disabled={empty}
        aria-label={label && value ? `${label}: ${value.label}` : undefined}
        className={cn(
          'inline-flex min-h-11 min-w-0 items-center gap-2 rounded-full px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60',
          label && '@max-[480px]:border @max-[480px]:border-border @max-[480px]:text-xs',
        )}
      >
        {value ? (
          <>
            <ProviderDot provider={value.provider} />
            <span className="truncate">{value.label}</span>
            {!label && leftToday(value.id) === 0 && (
              <span className="text-destructive shrink-0 text-xs">{t('usage.usedUp')}</span>
            )}
          </>
        ) : (
          <span>{t(empty ? 'chat.noModels' : 'chat.chooseModel')}</span>
        )}
        <ChevronDownIcon
          aria-hidden="true"
          className={cn('size-4 shrink-0 text-muted-foreground', label && '@max-[480px]:hidden')}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="end"
          collisionPadding={8}
          sideOffset={4}
          className="z-50 max-h-[70vh] max-w-[calc(100vw-1rem)] min-w-72 overflow-y-auto rounded-lg border border-border bg-surface p-1 text-foreground"
        >
          <DropdownMenu.RadioGroup value={value?.id} onValueChange={onChange}>
            {groupByProvider(models).map(([provider, group]) => (
              <DropdownMenu.Group key={provider} aria-labelledby={`${baseId}-${provider}`}>
                <DropdownMenu.Label
                  id={`${baseId}-${provider}`}
                  className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground"
                >
                  {t(`providers.${provider}`)}
                </DropdownMenu.Label>
                {group.map((m) => {
                  const item = (
                    <DropdownMenu.RadioItem
                      key={m.id}
                      value={m.id}
                      className={cn(
                        'flex min-h-11 cursor-pointer items-start gap-2 rounded-md px-3 py-2 text-sm outline-none',
                        'data-[highlighted]:bg-accent focus-visible:outline-2 focus-visible:outline-ring',
                      )}
                    >
                      <ProviderDot provider={m.provider} className="mt-1.5" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                          {m.label}
                          {m.chatOnly && <Tag>{t('chat.chatOnly')}</Tag>}
                          {isRateLimited(m.id) && (
                            <span className="rounded-sm bg-accent px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                              {t('chat.rateLimitedBadge')}
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground">{t(m.descriptionKey)}</span>
                        <QuotaLine left={leftToday(m.id)} />
                      </span>
                      <DropdownMenu.ItemIndicator>
                        <CheckIcon aria-hidden="true" className="mt-0.5 size-4" />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  );
                  // On the whole row, so that the arrow keys show it too.
                  return m.chatOnly ? (
                    <Tooltip key={m.id} text={t('chat.chatOnlyHint')} side="top" align="end">
                      {item}
                    </Tooltip>
                  ) : (
                    item
                  );
                })}
              </DropdownMenu.Group>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function QuotaLine({ left }: { left: number | null }) {
  const t = useTranslations('chat');
  if (left === null) return null;
  return left === 0 ? (
    <span className="text-destructive text-xs font-medium">
      {t('quotaUsedUp', { time: quotaResetTime() })}
    </span>
  ) : (
    <span className="text-xs text-muted-foreground">
      {t('quotaLeft', { left: formatCount(left) })}
    </span>
  );
}
