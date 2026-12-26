import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ModelInfo, ModelUsage } from '@ai-chatbot/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import { clearRateLimited, markRateLimited } from '@/libs/rateLimitedModels';
import { ModelPicker } from './index';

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

  it('tags a chat-only model, and says what that means on hover', async () => {
    const { user, onChange } = setup({ models: [A, { ...B, chatOnly: true }] });
    await user.click(screen.getByRole('button', { name: /Gemini Flash Lite/ }));
    const item = await screen.findByRole('menuitemradio', { name: /Nemotron/ });
    expect(screen.getByRole('menuitemradio', { name: /Gemini/ })).not.toHaveTextContent('Chỉ chat');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.hover(within(item).getByText('Chỉ chat'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(messages.chat.chatOnlyHint);
    await user.click(item);
    expect(onChange).toHaveBeenCalledWith(B.id);
  });

  it('says it to the arrow keys too', async () => {
    const { user } = setup({ models: [A, { ...B, chatOnly: true }] });
    screen.getByRole('button', { name: /Gemini Flash Lite/ }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('tooltip')).toHaveTextContent(messages.chat.chatOnlyHint);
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

  describe('daily quota (FR-22)', () => {
    const of = (m: ModelInfo, used: number, limit: number | null): ModelUsage => ({
      modelId: m.id,
      label: m.label,
      provider: m.provider,
      used,
      limit,
      turns: 1,
    });
    const trigger = () => screen.getByRole('button', { name: /Gemini Flash Lite/ });

    it('says what is left of each model that has a limit', async () => {
      const { user } = setup({ usage: [of(A, 31_000, 50_000), of(B, 9_000, null)] });
      expect(trigger()).not.toHaveTextContent('token');
      await user.click(trigger());
      const item = await screen.findByRole('menuitemradio', { name: /Gemini Flash Lite/ });
      expect(item).toHaveTextContent('Còn 19.000 token hôm nay');
      expect(screen.getByRole('menuitemradio', { name: /Nemotron/ })).not.toHaveTextContent(
        /hôm nay/,
      );
    });

    it('a used-up model says until when, and can still be picked', async () => {
      const { user, onChange } = setup({ usage: [of(B, 60_000, 50_000)] });
      expect(trigger()).not.toHaveTextContent('Đã hết hôm nay');
      await user.click(trigger());
      const item = await screen.findByRole('menuitemradio', { name: /Nemotron/ });
      expect(within(item).getByText('Đã hết hôm nay · làm mới lúc 07:00')).toHaveClass(
        'text-destructive',
      );
      await user.click(item);
      expect(onChange).toHaveBeenCalledWith(B.id);
    });

    it('the button says so when the chosen model is used up', () => {
      setup({ usage: [of(A, 50_000, 50_000)] });
      expect(trigger()).toHaveTextContent('Đã hết hôm nay');
    });

    it('but not as one of two pickers, where there is no room', () => {
      setup({ usage: [of(A, 50_000, 50_000)], label: 'Model thứ nhất' });
      expect(trigger()).not.toHaveTextContent('Đã hết hôm nay');
    });
  });
});
