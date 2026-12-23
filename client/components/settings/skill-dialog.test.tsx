import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { Skill } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/messages/vi.json';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  apiFetch,
}));

import { ApiError } from '@/lib/api';
import { SkillDialog } from './skill-dialog';

const t = messages.skills;
const SKILL: Skill = { id: 's1', name: 'dich', description: 'Dịch', instructions: 'Dịch đi' };

beforeEach(() => {
  apiFetch.mockReset();
});

function setup(skill?: Skill) {
  const onOpenChange = vi.fn();
  const onSaved = vi.fn();
  render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <SkillDialog open skill={skill} onOpenChange={onOpenChange} onSaved={onSaved} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  const name = screen.getByRole('textbox', { name: t.nameLabel });
  const description = screen.getByRole('textbox', { name: t.descriptionLabel });
  const instructions = screen.getByRole('textbox', { name: t.instructionsLabel });
  const submit = screen.getByRole('button', { name: skill ? t.save : t.create });
  const user = userEvent.setup({ delay: null });
  return { onOpenChange, onSaved, name, description, instructions, submit, user };
}

describe('SkillDialog', () => {
  it('creates a skill, without the slash the user typed, and closes', async () => {
    apiFetch.mockResolvedValue({ skill: SKILL });
    const { user, name, description, instructions, submit, onSaved, onOpenChange } = setup();
    await user.type(name, '/dich');
    await user.type(description, ' Dịch ');
    await user.type(instructions, 'Dịch đi');
    await user.click(submit);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(SKILL));
    expect(apiFetch).toHaveBeenCalledWith('/skills', {
      method: 'POST',
      body: JSON.stringify({ name: 'dich', description: 'Dịch', instructions: 'Dịch đi' }),
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows what is wrong beside each field and sends nothing', async () => {
    const { user, name, description, instructions, submit } = setup();
    await user.type(name, 'Dịch');
    fireEvent.change(description, { target: { value: 'x'.repeat(121) } });
    await user.click(submit);
    expect(name).toHaveAccessibleDescription(messages.errors.NAME_INVALID);
    expect(name).toBeInvalid();
    expect(name).toHaveFocus();
    expect(description).toHaveAccessibleDescription(messages.errors.TEXT_TOO_LONG);
    expect(instructions).toHaveAccessibleDescription(
      expect.stringContaining(messages.errors.REQUIRED),
    );
    expect(apiFetch).not.toHaveBeenCalled();
    // Fixing a field clears its error.
    await user.clear(name);
    expect(name).not.toBeInvalid();
  });

  it('counts the instructions in code points', () => {
    const { instructions } = setup();
    fireEvent.change(instructions, { target: { value: '😀'.repeat(1200) } });
    expect(screen.getByText('1.200 / 4.000')).toBeInTheDocument();
  });

  it('puts NAME_TAKEN beside the name and keeps the dialog open', async () => {
    apiFetch.mockRejectedValue(
      new ApiError(409, { code: 'VALIDATION_FAILED', fields: { name: 'NAME_TAKEN' } }),
    );
    const { user, submit, name, onOpenChange, onSaved } = setup(SKILL);
    expect(name).toHaveValue('dich');
    await user.click(submit);
    await waitFor(() => expect(name).toHaveAccessibleDescription(messages.errors.NAME_TAKEN));
    expect(onSaved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('shows a failure that belongs to no field as an alert and allows a retry', async () => {
    apiFetch
      .mockRejectedValueOnce(new ApiError(409, { code: 'LIMIT_REACHED' }))
      .mockResolvedValueOnce({ skill: SKILL });
    const { user, submit, onSaved } = setup(SKILL);
    await user.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.LIMIT_REACHED);
    await user.click(submit);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
});
