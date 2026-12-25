import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';
import type { ChatMessage } from '@/libs/chatTransport';
import { toolPart, waitingPart } from '@/test/chat';
import { useApprovals } from './useApprovals';

const answer = (...parts: ChatMessage['parts']): ChatMessage => ({
  id: 'a1',
  role: 'assistant',
  parts,
});
const two = answer(waitingPart(), waitingPart({ toolCallId: 'w2' }, { label: 'Sửa trang' }));

function setup(first: ChatMessage | undefined, busy = false) {
  const onDecided = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NextIntlClientProvider locale="vi" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
  const view = renderHook((p) => useApprovals({ ...p, onDecided }), {
    wrapper,
    initialProps: { answer: first, busy },
  });
  return { ...view, onDecided };
}

describe('useApprovals', () => {
  it.each([undefined, answer(toolPart()), { ...two, role: 'user' as const }])(
    'is not there when nothing waits',
    (message) => {
      const { result } = setup(message);
      expect(result.current.waits).toBe(false);
      expect(result.current.notice).toBe('');
    },
  );

  it('hands over once every call has a choice, the last one of each', () => {
    const { result, onDecided } = setup(two);
    act(() => result.current.choose('w1', true));
    act(() => result.current.choose('w1', false));
    expect(result.current.choices.get('w1')).toBe(false);
    expect(onDecided).not.toHaveBeenCalled();
    act(() => result.current.choose('w2', true));
    expect(onDecided).toHaveBeenCalledTimes(1);
    expect([...onDecided.mock.calls[0][0]]).toEqual([
      ['w1', false],
      ['w2', true],
    ]);
    // A refusal shows the boxes again: nothing leaves on an old choice.
    expect(result.current.choices.size).toBe(0);
  });

  it('forgets the choices when the answer waits for something else', () => {
    const { result, rerender } = setup(two);
    act(() => result.current.choose('w1', true));
    const next = answer(...two.parts, waitingPart({ toolCallId: 'w3' }));
    rerender({ answer: next, busy: false });
    expect(result.current.choices.size).toBe(0);
  });

  it('does nothing while an answer is running, and is announced after it', async () => {
    const { result, rerender, onDecided } = setup(two, true);
    expect(result.current.waits).toBe(false);
    act(() => result.current.choose('w1', true));
    expect(onDecided).not.toHaveBeenCalled();
    rerender({ answer: two, busy: false });
    await waitFor(() =>
      expect(result.current.notice).toBe(
        'Đang chờ bạn cho phép: Notion muốn tạo trang và Notion muốn sửa trang.',
      ),
    );
  });
});
