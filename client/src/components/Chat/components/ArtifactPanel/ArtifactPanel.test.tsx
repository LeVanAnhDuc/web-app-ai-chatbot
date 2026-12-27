import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { ArtifactPanel } from './index';

const t = messages.chat.artifact;
const artifact = {
  key: 'html:shop',
  kind: 'html' as const,
  title: 'Shop',
  versions: [
    { code: '<!doctype html><p>one', closed: true },
    { code: '<!doctype html><p>two', closed: true },
  ],
};

function show(over: Partial<React.ComponentProps<typeof ArtifactPanel>> = {}) {
  const onVersion = vi.fn();
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ArtifactPanel
        artifact={artifact}
        version={1}
        writing={false}
        wide
        onVersion={onVersion}
        onClose={onClose}
        {...over}
      />
    </NextIntlClientProvider>,
  );
  return { onVersion, onClose };
}

describe('ArtifactPanel', () => {
  it('runs the page in a frame without the origin of the app', () => {
    show();
    const frame = screen.getByTitle('Trang đang chạy: Shop');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
    expect(frame.getAttribute('srcdoc')).toContain('<p>two');
  });

  it('shows the code while the page is written, never a frame', async () => {
    show({ writing: true });
    expect(screen.getByRole('tab', { name: t.code })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: t.preview }));
    expect(screen.getByText(t.previewLater)).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('changes the version', async () => {
    const { onVersion } = show();
    await userEvent.selectOptions(screen.getByLabelText(t.versions), '0');
    expect(onVersion).toHaveBeenCalledWith(0);
  });

  it('is a dialog that Escape closes on a small screen', async () => {
    const { onClose } = show({ wide: false });
    expect(screen.getByRole('dialog', { name: 'Xem Shop' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
