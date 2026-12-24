import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/vi.json';
import { history, renderIntl } from './test-utils';
import { UsageChart } from './usage-chart';

const t = messages.usage;
const plot = () => screen.getByRole('slider', { name: t.chartLabel });
const columns = (c: HTMLElement) => c.querySelectorAll<HTMLElement>('[data-day]');

describe('UsageChart', () => {
  it('draws 30 days with totals, axis, legend and the hint in the browser time zone', () => {
    const { container } = renderIntl(<UsageChart history={history()} />);
    expect(columns(container)).toHaveLength(30);
    expect(screen.getByText('31.001 token')).toBeInTheDocument();
    expect(screen.getByText('7 lượt hỏi · trung bình 0,2 lượt mỗi ngày')).toBeInTheDocument();
    for (const day of ['25/11', '10/12']) expect(screen.getAllByText(day)[0]).toBeInTheDocument();
    const legend = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(legend).toEqual(['Gemini Flash · 31.000', 'Model cũ · 1']);
    expect(screen.getByText(/từ 07:00 đến 07:00 theo giờ của bạn/)).toBeInTheDocument();
  });

  it('colours a segment by provider, muted without one, and keeps tiny ones visible', () => {
    const { container } = renderIntl(<UsageChart history={history()} />);
    const [gemini, unknown] = columns(container)[29].children;
    expect(gemini).toHaveClass('bg-provider-gemini', 'min-h-0.5');
    expect(unknown).toHaveClass('bg-muted-foreground', 'min-h-0.5');
    expect(columns(container)[0].children).toHaveLength(0);
  });

  it('starts on today; arrows, Home and End move the chosen day', async () => {
    renderIntl(<UsageChart history={history()} />);
    const user = userEvent.setup();
    const today = '24/12 · 30.001 token · 5 lượt hỏi';
    expect(screen.getByText(today)).toBeInTheDocument();
    await user.tab();
    expect(plot()).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(plot()).toHaveAttribute('aria-valuetext', today);
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('23/12 · 1.000 token · 2 lượt hỏi')).toBeInTheDocument();
    expect(plot()).toHaveAttribute('aria-valuenow', '29');
    await user.keyboard('{Home}{ArrowLeft}');
    expect(screen.getByText('25/11 · 0 token · 0 lượt hỏi')).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(screen.getByText(today)).toBeInTheDocument();
  });

  it('chooses the day whose column is pressed', () => {
    const { container } = renderIntl(<UsageChart history={history()} />);
    fireEvent.click(columns(container)[28]);
    expect(screen.getByText('23/12 · 1.000 token · 2 lượt hỏi')).toBeInTheDocument();
  });

  it('has a table of the 30 days for screen readers', () => {
    renderIntl(<UsageChart history={history()} />);
    const table = screen.getByRole('table', { name: t.tableCaption });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(30);
    const cells = [...rows[29].children].map((c) => c.textContent);
    expect(cells).toEqual(['24/12', '30.000', '1', '30.001', '5']);
  });

  it('says so instead of an empty chart when nothing was used', () => {
    renderIntl(<UsageChart history={history(true)} />);
    expect(screen.getByText(t.empty)).toBeInTheDocument();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
