import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { Markdown } from './index';

function renderMd(text: string) {
  return render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <Markdown text={text} />
    </NextIntlClientProvider>,
  );
}

describe('Markdown', () => {
  it('renders raw HTML as text, never as elements (Review Focus 3)', () => {
    const { container } = renderMd('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });

  it('renders a javascript: link without any href', () => {
    const { container } = renderMd('[x](javascript:alert(1))');
    expect(screen.getByText('x')).toBeInTheDocument();
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/javascript:/i);
    }
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('opens normal links in a new tab safely', () => {
    renderMd('[docs](https://example.com/a)');
    const link = screen.getByRole('link', { name: 'docs' });
    expect(link).toHaveAttribute('href', 'https://example.com/a');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('does not load remote images', () => {
    const { container } = renderMd('![cat](https://example.com/cat.png)');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('cat');
  });

  it('renders a fenced block as a CodeBlock with its language and a copy button', async () => {
    const user = userEvent.setup({ delay: null });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const { container } = renderMd('```ts\nconst a: number = 1;\n```');

    expect(screen.getByText('ts')).toBeInTheDocument();
    const code = container.querySelector('pre code');
    expect(code?.textContent).toBe('const a: number = 1;\n');
    // highlight.js produced token spans
    expect(code?.querySelector('[class*="hljs-"]')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: messages.chat.copy }));
    expect(writeText).toHaveBeenCalledWith('const a: number = 1;\n');
    expect(await screen.findByText(messages.chat.copied)).toBeInTheDocument();
  });

  it('renders a fence without a language as a block, not as an inline-code chip', () => {
    const { container } = renderMd('```\nplain text\n```');
    const code = container.querySelector('pre code');
    expect(code?.textContent).toBe('plain text\n');
    expect(code?.className ?? '').not.toContain('rounded-sm');
    expect(screen.getByText(messages.chat.codeNoLanguage)).toBeInTheDocument();
  });

  it('keeps in-page anchors as plain links and survives an unknown language', () => {
    const { container } = renderMd('Note[^1]\n\n[^1]: text\n\n```nonexistentlang\nx\n```');
    const anchors = [...container.querySelectorAll('a[href^="#"]')];
    expect(anchors.length).toBeGreaterThan(0);
    for (const a of anchors) expect(a).not.toHaveAttribute('target');
    expect(container.querySelector('pre code')?.textContent).toBe('x\n');
  });

  it('renders inline code, lists and GFM tables', () => {
    const { container } = renderMd(
      'Dùng `pnpm` nhé\n\n- một\n- hai\n\n| a | b |\n|---|---|\n| 1 | 2 |',
    );
    expect(container.querySelector('code')?.textContent).toBe('pnpm');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('table')).not.toBeNull();
  });
});
