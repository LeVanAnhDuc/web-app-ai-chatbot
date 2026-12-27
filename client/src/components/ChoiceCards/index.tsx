import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';

export interface Choice<T extends string> {
  value: T;
  label: string;
  hint?: string;
  Icon?: LucideIcon;
  lang?: string;
}

/** One of a few, each as a card. Native radios: arrow keys and screen readers come with them. */
export function ChoiceCards<T extends string>({
  legend,
  hint,
  choices,
  value,
  onChange,
}: {
  legend: string;
  hint?: string;
  choices: readonly Choice<T>[];
  value: T | null;
  onChange(value: T): void;
}) {
  const id = useId();
  return (
    <fieldset aria-describedby={hint && `${id}-hint`} className="min-w-0">
      <legend className="text-sm font-semibold">{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className="text-muted-foreground mt-0.5 text-sm">
          {hint}
        </p>
      )}
      <div className="mt-3 grid gap-3 min-[560px]:grid-cols-3">
        {choices.map(({ value: option, label, hint: note, Icon, lang }) => (
          <label
            key={option}
            lang={lang}
            className="border-border bg-surface hover:bg-ghost-hover has-checked:border-primary has-checked:bg-primary-tint has-focus-visible:outline-ring flex min-h-[72px] cursor-pointer items-center gap-3 rounded-md border px-4 py-3 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
          >
            <input
              type="radio"
              name={id}
              value={option}
              checked={option === value}
              onChange={() => onChange(option)}
              className="accent-primary size-4 shrink-0 outline-none"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{label}</span>
              {note && <span className="text-muted-foreground block text-xs">{note}</span>}
            </span>
            {Icon && <Icon aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
