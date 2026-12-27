import { PlusIcon, RotateCwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePackageText } from '@/hooks/usePackageText';
import { useEffect, useRef, type ReactNode } from 'react';
import type { CallableSkill } from '@/hooks/useSkills';
import { cn } from '@/libs/utils';

export type SkillMenuOption =
  { kind: 'skill'; skill: CallableSkill } | { kind: 'create' } | { kind: 'retry' };

/** Tells an option apart while the list around it changes. */
export const optionKey = (option: SkillMenuOption) =>
  option.kind === 'skill' ? option.skill.id : option.kind;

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
  failed,
  below,
  onActive,
  onPick,
}: {
  id: string;
  options: SkillMenuOption[];
  active: number;
  /** More options are on their way. */
  loading: boolean;
  /** The list that could not be loaded. */
  failed: 'own' | 'apps' | null;
  below: boolean;
  onActive(option: SkillMenuOption): void;
  onPick(option: SkillMenuOption): void;
}) {
  const t = useTranslations('skills');
  const say = usePackageText();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const content = (option: SkillMenuOption): ReactNode => {
    if (option.kind === 'skill') {
      return (
        <span className="min-w-0">
          <span className="block truncate font-semibold">/{option.skill.name}</span>{' '}
          <small className="text-muted-foreground block truncate text-xs">
            {say(option.skill.description)}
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
      {loading && options.length === 0 && (
        <p role="status" className="text-muted-foreground flex min-h-11 items-center px-3">
          {t('loading')}
        </p>
      )}
      {failed && options.length > 0 && (
        <p role="alert" className="text-destructive px-3 pt-2">
          {t(failed === 'own' ? 'loadFailed' : 'appsLoadFailed')}
        </p>
      )}
      <div ref={list} id={id} role="listbox" aria-label={t('menuLabel')} aria-busy={loading}>
        {options.map((option, i) => (
          <div
            key={optionKey(option)}
            id={optionId(id, i)}
            role="option"
            aria-selected={i === active}
            onMouseMove={() => onActive(option)}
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
