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
    { code: '<!doctype html><p>one', closed: true, messageId: 'a1' },
    { code: '<!doctype html><p>two', closed: true, messageId: 'a1', editId: 'e1' },
  ],
};

function show(over: Partial<React.ComponentProps<typeof ArtifactPanel>> = {}) {
  const onVersion = vi.fn();
  const onClose = vi.fn();
  const onDraft = vi.fn();
  const onSave = vi.fn(async () => undefined);
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ArtifactPanel
        artifact={artifact}
        version={1}
        writing={false}
        wide
        draft={null}
        onDraft={onDraft}
        onSave={onSave}
        edits="ready"
        onRetryEdits={vi.fn()}
        answering={false}
        sharedFrom={null}
        onVersion={onVersion}
        onClose={onClose}
        {...over}
      />
    </NextIntlClientProvider>,
  );
  return { onVersion, onClose, onDraft, onSave };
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

  it('says which version the user wrote', () => {
    show();
    const names = screen.getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(['Bản 1', 'Bản 2 · bạn sửa']);
  });

  it('starts a change from the version on screen and saves it once it differs', async () => {
    const { onDraft } = show();
    await userEvent.click(screen.getByRole('tab', { name: t.code }));
    await userEvent.click(screen.getByRole('button', { name: t.edit }));
    expect(onDraft).toHaveBeenCalledWith('<!doctype html><p>two');
  });

  it('previews and saves the changed code', async () => {
    const { onSave } = show({ draft: '<!doctype html><p>mine' });
    expect(screen.getByTitle('Trang đang chạy: Shop').getAttribute('srcdoc')).toContain('<p>mine');
    await userEvent.click(screen.getByRole('tab', { name: t.code }));
    expect(screen.getByRole('textbox', { name: 'Code của Shop' })).toHaveValue(
      '<!doctype html><p>mine',
    );
    await userEvent.click(screen.getByRole('button', { name: t.save }));
    expect(onSave).toHaveBeenCalledWith('<!doctype html><p>mine');
  });

  it('takes fast typing although the draft comes back later', async () => {
    const { onDraft } = show({ draft: '<!doctype html><p>two' });
    await userEvent.click(screen.getByRole('tab', { name: t.code }));
    const box = screen.getByRole('textbox', { name: 'Code của Shop' });
    await userEvent.type(box, 'abc', { initialSelectionStart: 0, initialSelectionEnd: 0 });
    expect(onDraft).toHaveBeenLastCalledWith('abc<!doctype html><p>two');
    expect(box).toHaveValue('abc<!doctype html><p>two');
  });

  it('asks before it drops a change', async () => {
    const { onDraft } = show({ draft: '<!doctype html><p>mine' });
    await userEvent.click(screen.getByRole('tab', { name: t.code }));
    await userEvent.click(screen.getByRole('button', { name: t.cancel }));
    expect(onDraft).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: t.drop }));
    expect(onDraft).toHaveBeenCalledWith(null);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([
    ['nothing changed', { draft: '<!doctype html><p>two' }],
    ['an answer is coming in', { draft: 'x', answering: true }],
    ['the versions of the user are not known', { draft: 'x', edits: 'loading' as const }],
    ['there is no code left', { draft: ' ' }],
  ])('does not save when %s', async (_why, over) => {
    show(over);
    await userEvent.click(screen.getByRole('tab', { name: t.code }));
    expect(screen.getByRole('button', { name: t.save })).toBeDisabled();
  });

  it('shows the page on a chosen screen without loading it again', async () => {
    show();
    const frame = screen.getByTitle('Trang đang chạy: Shop');
    await userEvent.click(screen.getByRole('radio', { name: t.devicePhone }));
    expect(screen.getByTitle('Trang đang chạy: Shop')).toBe(frame);
    expect(frame).toHaveStyle({ width: '375px', height: '812px' });

    await userEvent.click(screen.getByRole('radio', { name: t.deviceCustom }));
    const width = screen.getByRole('textbox', { name: t.deviceWidth });
    await userEvent.clear(width);
    await userEvent.type(width, '1024');
    expect(frame).toHaveStyle({ width: '1024px' });
    // Too small to take: the last number stays until it is left, then the smallest one.
    await userEvent.clear(width);
    await userEvent.type(width, '50{Enter}');
    expect(frame).toHaveStyle({ width: '240px' });
    screen.getByRole('separator').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(frame).toHaveStyle({ width: '250px' });
    await userEvent.click(screen.getByRole('radio', { name: t.deviceFit }));
    expect(frame.style.width).toBe('');
  });

  it('is a dialog that Escape closes on a small screen', async () => {
    const { onClose } = show({ wide: false });
    expect(screen.getByRole('dialog', { name: 'Xem Shop' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
