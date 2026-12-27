import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import messages from '@/locales/vi';
import { history, renderIntl } from '@/test/usage';
import { UsageChart } from './index';

const t = messages.usage;
const plot = () => screen.getByRole('slider', { name: t.chartLabel });
const columns = (c: HTMLElement) => c.querySelectorAll<HTMLElement>('[data-day]');

describe('UsageChart', () => {
  it('draws 30 days with totals, axis, legend and the hint in the browser time zone', () => {
    const { container } = renderIntl(<UsageChart history={history()} />);
    expect(columns(container)).toHaveLength(30);
    expect(screen.getByText('31.001 token')).toBeInTheDocument();
    expect(screen.getByText('7 lượt hỏi · trung bình 0,2 lượt mỗi ngày')).toBeInTheDocument();
    const axis = [...screen.getByTestId('usage-axis').children].map((c) => c.textContent);
    expect(axis).toEqual(['25/11', '09/12', '24/12']);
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

  it('tells models of one provider apart, the same way in the columns and the legend', () => {
    const data = history();
    data.models = ['a', 'b', 'c'].map((modelId) => ({
      modelId,
      label: modelId,
      provider: 'gemini',
    }));
    data.days[29].models = data.models.map(({ modelId }) => ({ modelId, tokens: 10, turns: 1 }));
    const { container } = renderIntl(<UsageChart history={data} />);
    const shades = (nodes: Iterable<Element>) =>
      [...nodes].map((n) => /shade-\w+/.exec(n.className)?.[0]);
    const expected = [undefined, 'shade-light', 'shade-dark'];
    expect(shades(columns(container)[29].children)).toEqual(expected);
    expect(shades(screen.getAllByRole('listitem').map((li) => li.children[0]))).toEqual(expected);
  });

  it('starts on today; arrows, Home and End move the chosen day', async () => {
    renderIntl(<UsageChart history={history()} />);
    const user = userEvent.setup();
    const today = '24/12 · 30.001 token · 5 lượt hỏi';
    expect(screen.getByText(today)).toBeInTheDocument();
    await user.tab();
    expect(plot()).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(plot()).toHaveAttribute(
      'aria-valuetext',
      `${today}. Gemini Flash · 30.000 token · 4 lượt. Model cũ · 1 token · 1 lượt`,
    );
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('23/12 · 1.000 token · 2 lượt hỏi')).toBeInTheDocument();
    expect(plot()).toHaveAttribute('aria-valuenow', '29');
    await user.keyboard('{Home}{ArrowLeft}');
    expect(screen.getByText('25/11 · 0 token · 0 lượt hỏi')).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(screen.getByText(today)).toBeInTheDocument();
  });

  it('lists each model of the chosen day by name, keeping room for all of them', async () => {
    renderIntl(<UsageChart history={history()} />);
    const lines = () => [...screen.getByTestId('usage-day').children].map((c) => c.textContent);
    expect(lines()).toEqual([
      '24/12 · 30.001 token · 5 lượt hỏi',
      'Gemini Flash · 30.000 token · 4 lượt',
      'Model cũ · 1 token · 1 lượt',
    ]);
    expect(screen.getByTestId('usage-day')).toHaveStyle({ height: '48px' });
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{ArrowLeft}');
    expect(lines()).toEqual([
      '23/12 · 1.000 token · 2 lượt hỏi',
      'Gemini Flash · 1.000 token · 2 lượt',
    ]);
    expect(screen.getByTestId('usage-day')).toHaveStyle({ height: '48px' });
  });

  /** jsdom has no layout: 300px from x = 100, so a day is 10px wide. */
  function placedPlot() {
    renderIntl(<UsageChart history={history()} />);
    plot().getBoundingClientRect = () => ({ left: 100, width: 300 }) as DOMRect;
    return plot();
  }
  const chosen = () => Number(plot().getAttribute('aria-valuenow'));
  const press = { button: 0, pointerId: 1 };

  it('chooses the day under a press, and follows a drag clamped at both ends', () => {
    const el = placedPlot();
    fireEvent.pointerDown(el, { ...press, clientX: 385 });
    expect(chosen()).toBe(29);
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 105 });
    expect(chosen()).toBe(1);
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 255 });
    expect(chosen()).toBe(16);
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 900 });
    expect(chosen()).toBe(30);
    fireEvent.pointerMove(el, { pointerId: 1, clientX: -50 });
    expect(chosen()).toBe(1);
  });

  it('ignores hover, another mouse button, and moves after the press has ended', () => {
    const el = placedPlot();
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 105 });
    fireEvent.pointerDown(el, { button: 2, pointerId: 1, clientX: 105 });
    expect(chosen()).toBe(30);
    for (const end of [fireEvent.pointerUp, fireEvent.pointerCancel]) {
      fireEvent.pointerDown(el, { ...press, clientX: 255 });
      end(el, { pointerId: 1 });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: 105 });
      expect(chosen()).toBe(16);
    }
  });

  it('leaves vertical scrolling to the page', () => {
    renderIntl(<UsageChart history={history()} />);
    expect(plot()).toHaveClass('touch-pan-y');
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
