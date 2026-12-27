import type { ReactNode } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { AuthPreview } from './components/AuthPreview';
import { LanguageLink } from './components/LanguageLink';
import { ProviderStrip } from './components/ProviderStrip';

/**
 * Split screen from 1024px: form left, preview panel (~56%) right.
 * Below 1024px: form only, with the provider strip above the heading (MASTER §Auth).
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="bg-surface flex min-h-dvh w-full">
      <main className="flex min-w-0 flex-1 flex-col px-[var(--space-lg)] pt-5 pb-6 lg:px-12 lg:py-7">
        <div className="flex items-center justify-between gap-3">
          <BrandMark />
          <LanguageLink />
        </div>
        <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-6">
          <div className="lg:hidden">
            <ProviderStrip />
          </div>
          {children}
        </div>
      </main>
      <aside className="bg-background border-border hidden w-[56%] flex-none flex-col justify-center border-l p-10 lg:flex">
        <AuthPreview />
      </aside>
    </div>
  );
}
