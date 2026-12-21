'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { normalizeTitle } from '@ai-chatbot/shared';
import { beginRename } from '@/lib/rename-active';

/**
 * In-place rename. Enter or leaving the field saves; Esc cancels; an empty or unchanged title
 * cancels without a request. Exactly one of onSubmit / onCancel fires, once. No `maxLength`:
 * the length rule is applied on submit (toast), so a long paste is refused, not truncated.
 */
export function RenameInput({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: string;
  onSubmit: (title: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('app');
  const ref = useRef<HTMLInputElement>(null);
  // Enter / Esc end the edit, and the field then loses focus (blur) as it unmounts.
  const finished = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
    return beginRename();
  }, []);

  function finish(save: boolean) {
    if (finished.current) return;
    finished.current = true;
    const next = normalizeTitle(ref.current?.value ?? '');
    if (save && next !== '' && next !== initial) onSubmit(next);
    else onCancel();
  }

  return (
    <input
      ref={ref}
      type="text"
      defaultValue={initial}
      aria-label={t('renameLabel')}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      className="bg-surface border-input-border focus-visible:outline-ring h-11 w-full rounded-sm border px-3 text-sm focus-visible:outline-2"
    />
  );
}
