import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { AuthShell } from './index';

describe('AuthShell', () => {
  it('renders the form, the provider strip and an aria-hidden preview', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    );
    const { container } = render(
      <NextIntlClientProvider locale="vi" messages={messages}>
        <AuthShell>
          <h1>Form here</h1>
        </AuthShell>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Form here' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: messages.providers.label })).toBeInTheDocument();
    expect(container.querySelector('aside [aria-hidden="true"]')).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
