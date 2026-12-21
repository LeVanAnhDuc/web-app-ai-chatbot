import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';
import { clearRateLimited, markRateLimited } from '@/lib/rate-limited-models';
import { ModelPicker } from './model-picker';

const A: ModelInfo = {
  id: 'gemini-flash-lite',
  provider: 'gemini',
  label: 'Gemini Flash Lite',
  descriptionKey: 'models.gemini-flash-lite.description',
};
const B: ModelInfo = {
  id: 'nemotron-lightning',
  provider: 'openrouter',
  label: 'Nemotron Lightning',
  descriptionKey: 'models.nemotron-lightning.description',
};

function setup(props: Partial<React.ComponentProps<typeof ModelPicker>> = {}) {
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <ModelPicker models={[A, B]} value={A} onChange={onChange} {...props} />
    </NextIntlClientProvider>,
  );
  return { onChange, user: userEvent.setup() };
}

afterEach(() => {
  cleanup();
  clearRateLimited();
});

describe('ModelPicker', () => {
  it('shows the selected model on the trigger', () => {
    setup();
    expect(screen.getByRole('button', { name: /Gemini Flash Lite/ })).toBeInTheDocument();
  });

  it('is disabled with a notice when there are no models', () => {
    setup({ models: [], value: null });
    const trigger = screen.getByRole('button', { name: /Chưa có model nào khả dụng/ });
    expect(trigger).toBeDisabled();
  });

  it('groups by provider, with description and a check on the selected one', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Gemini Flash Lite/ }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Gemini')).toBeInTheDocument();
    expect(within(menu).getByText('OpenRouter')).toBeInTheDocument();
    // Real vi.json text, not a missing-message fallback key.
    expect(within(menu).getByText('Nhanh và nhẹ, hợp với hỏi đáp hằng ngày.')).toBeInTheDocument();
    expect(
      within(menu).getByText(messages.models['nemotron-lightning'].description),
    ).toBeInTheDocument();
    expect(within(menu).queryByText(/^models\./)).not.toBeInTheDocument();
    const group = within(menu).getByRole('group', { name: 'Gemini' });
    expect(group).toBeInTheDocument();
    const selected = within(menu).getByRole('menuitemradio', { name: /Gemini Flash Lite/ });
    expect(selected).toHaveAttribute('aria-checked', 'true');
    expect(within(menu).getByRole('menuitemradio', { name: /Nemotron/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('marks a rate-limited model yet keeps it selectable', async () => {
    markRateLimited(B.id);
    const { user, onChange } = setup();
    await user.click(screen.getByRole('button', { name: /Gemini Flash Lite/ }));
    const item = await screen.findByRole('menuitemradio', { name: /Nemotron/ });
    expect(within(item).getByText('Hết hạn mức')).toBeInTheDocument();
    await user.click(item);
    expect(onChange).toHaveBeenCalledWith(B.id);
  });

  it('keyboard: arrows move, Enter selects, Escape closes', async () => {
    const { user, onChange } = setup();
    screen.getByRole('button', { name: /Gemini Flash Lite/ }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
