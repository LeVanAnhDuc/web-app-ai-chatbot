import { PlusIcon, RotateCwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Skill } from '@ai-chatbot/shared';
import { cn } from '@/libs/utils';

export type SkillMenuOption =
  | { kind: 'skill'; skill: Skill }
  | { kind: 'create' }
  | { kind: 'retry' };

export const optionId = (listId: string, index: number) => `${listId}-${index}`;

/**
 * The list above the composer, or under it when `below`. It never takes the focus: the textarea keeps it, handles the
 * keys and points here with aria-activedescendant.
 */
export function SkillMenu({
  id,
  options,
  active,
  loading,
  below,
  onActive,
  onPick,
}: {
  id: string;
  options: SkillMenuOption[];
  active: number;
  loading: boolean;
  below: boolean;
  onActive(index: number): void;
  onPick(option: SkillMenuOption): void;
}) {
  const t = useTranslations('skills');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const content = (option: SkillMenuOption): ReactNode => {
    if (option.kind === 'skill') {
      return (
        <span className="min-w-0">
          <span className="block truncate font-semibold">/{option.skill.name}</span>{' '}
          <small className="text-muted-foreground block truncate text-xs">
            {option.skill.description}
          </small>
        </span>
      );
    }
    const Icon = option.kind === 'create' ? PlusIcon : RotateCwIcon;
    return (
      <>
        <Icon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
        {t(option.kind === 'create' ? 'createNew' : 'retry')}
      </>
    );
  };

  return (
    <div
      // Pressing anywhere in the menu must not take the focus out of the textarea.
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        'border-border bg-surface shadow-pop absolute inset-x-0 z-20 max-h-[min(320px,50dvh)] overflow-y-auto rounded-md border p-1 text-sm min-[700px]:right-auto min-[700px]:w-[400px]',
        below ? 'top-[calc(100%+8px)]' : 'bottom-[calc(100%+8px)]',
      )}
    >
      {loading && (
        <p role="status" className="text-muted-foreground flex min-h-11 items-center px-3">
          {t('loading')}
        </p>
      )}
      {options[0]?.kind === 'retry' && (
        <p role="alert" className="text-destructive px-3 pt-2">
          {t('loadFailed')}
        </p>
      )}
      <div ref={list} id={id} role="listbox" aria-label={t('menuLabel')} aria-busy={loading}>
        {options.map((option, i) => (
          <div
            key={option.kind === 'skill' ? option.skill.id : option.kind}
            id={optionId(id, i)}
            role="option"
            aria-selected={i === active}
            onMouseMove={() => onActive(i)}
            onClick={() => onPick(option)}
            className={cn(
              'relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-sm px-3 py-1.5',
              i === active && 'bg-primary-tint',
              // The divider above "create" is drawn, not an element: a listbox holds only options.
              option.kind === 'create' &&
                i > 0 &&
                'before:bg-border mt-[9px] before:absolute before:inset-x-0 before:-top-[5px] before:h-px',
            )}
          >
            {content(option)}
          </div>
        ))}
      </div>
    </div>
  );
}
