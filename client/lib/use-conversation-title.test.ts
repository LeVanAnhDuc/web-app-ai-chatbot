import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useConversationTitle } from './use-conversation-title';

describe('useConversationTitle', () => {
  it('starts from the initial title', () => {
    const { result } = renderHook(() => useConversationTitle('t-initial', 'Xin chào'));
    expect(result.current[0]).toBe('Xin chào');
  });

  it('starts null for a conversation without a title yet', () => {
    const { result } = renderHook(() => useConversationTitle('t-null', null));
    expect(result.current[0]).toBeNull();
  });

  it('updates every subscriber of the same id, and no other id', () => {
    const a = renderHook(() => useConversationTitle('t-shared', 'Cũ'));
    const b = renderHook(() => useConversationTitle('t-shared', 'Cũ'));
    const other = renderHook(() => useConversationTitle('t-other', 'Khác'));

    act(() => a.result.current[1]('Mới'));

    expect(a.result.current[0]).toBe('Mới');
    expect(b.result.current[0]).toBe('Mới');
    expect(other.result.current[0]).toBe('Khác');
  });

  it('keeps the updated title for a later mount of the same id', () => {
    const first = renderHook(() => useConversationTitle('t-remount', null));
    act(() => first.result.current[1]('Đã đặt'));
    first.unmount();
    const second = renderHook(() => useConversationTitle('t-remount', null));
    expect(second.result.current[0]).toBe('Đã đặt');
  });
});
