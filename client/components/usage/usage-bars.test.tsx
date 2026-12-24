import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/vi.json';
import { model, renderIntl } from './test-utils';
import { UsageBars } from './usage-bars';

const t = messages.usage;

function setup(...models: ReturnType<typeof model>[]) {
  return renderIntl(<UsageBars today={{ resetsAt: '2026-12-25T00:00:00.000Z', models }} />);
}
const row = () => screen.getByRole('listitem');
const meter = () => screen.getByRole('meter', { name: 'Gemini Flash' });
const fill = () => meter().firstElementChild as HTMLElement;

describe('UsageBars', () => {
  it('shows what was used of the limit and what is left', () => {
    setup(model());
    expect(row()).toHaveTextContent('31.000 / 50.000 token · 18 lượt');
    expect(row()).toHaveTextContent('Còn 19.000 token');
    expect(fill()).toHaveStyle({ width: '62%' });
    expect(fill()).toHaveClass('bg-primary');
    expect(meter()).toHaveAttribute('aria-valuenow', '31000');
  });

  it.each([
    ['at the limit', 50000, 50000],
    ['past the limit', 50200, 50000],
    ['with a limit of 0', 0, 0],
  ])('says it is used up %s', (_, used, limit) => {
    setup(model({ used, limit }));
    expect(row()).toHaveTextContent(t.usedUp);
    expect(row()).not.toHaveTextContent('Còn');
    expect(fill()).toHaveStyle({ width: '100%' });
    expect(fill()).toHaveClass('bg-destructive');
  });

  it('has no bar without a limit', () => {
    setup(model({ limit: null }));
    expect(row()).toHaveTextContent('31.000 token · 18 lượt');
    expect(row()).toHaveTextContent(t.unlimited);
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('says so when there is no model', () => {
    setup();
    expect(screen.getByText(t.noModels)).toBeInTheDocument();
  });
});
