import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@/libs/chatTransport';
import { useArtifacts } from './useArtifacts';

const answer = (id: string, body: string, closed = true): ChatMessage => ({
  id,
  role: 'assistant',
  parts: [
    {
      type: 'text',
      text: `\`\`\`html\n<!doctype html><title>Shop</title>${body}${closed ? '\n```' : ''}`,
    },
  ],
});

function screen(wide: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}
const setup = (messages: ChatMessage[], writing: boolean) =>
  renderHook(({ m, w }) => useArtifacts(m, w), { initialProps: { m: messages, w: writing } });

describe('useArtifacts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens a page that is being written, follows it, and stays closed once closed', () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a', false)], true);
    expect(result.current.open).toMatchObject({ version: 0, writing: true });
    rerender({ m: [answer('1', 'ab', false)], w: true });
    expect(result.current.open?.artifact.versions[0]?.code).toContain('ab');

    act(() => result.current.close());
    rerender({ m: [answer('1', 'abc', false)], w: true });
    expect(result.current.open).toBeNull();

    // The next answer opens again, on its own version.
    rerender({ m: [answer('1', 'abc'), answer('2', 'new', false)], w: true });
    expect(result.current.open).toMatchObject({ version: 1, writing: true });
    rerender({ m: [answer('1', 'abc'), answer('2', 'new')], w: false });
    expect(result.current.open).toMatchObject({ version: 1, writing: false });
  });

  it('shows another version of a page that opened by itself', () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a'), answer('2', 'b', false)], true);
    rerender({ m: [answer('1', 'a'), answer('2', 'b')], w: false });
    expect(result.current.open?.version).toBe(1);
    act(() => void result.current.setVersion(0));
    expect(result.current.open?.version).toBe(0);
  });

  it('stays open when the title comes after the first lines', () => {
    screen(true);
    const untitled: ChatMessage = {
      id: '2',
      role: 'assistant',
      parts: [{ type: 'text', text: '```html\n<!doctype html>\n<head>' }],
    };
    const { result, rerender } = setup([answer('1', 'a'), untitled], true);
    expect(result.current.open?.artifact.title).toBe('');
    rerender({ m: [answer('1', 'a'), answer('2', 'b', false)], w: true });
    expect(result.current.open).toMatchObject({ artifact: { title: 'Shop' }, version: 1 });
  });

  it('opens nothing by itself on a phone or for stored answers', () => {
    screen(false);
    expect(setup([answer('1', 'a', false)], true).result.current.open).toBeNull();
    screen(true);
    expect(setup([answer('1', 'a')], false).result.current.open).toBeNull();
  });

  it('closes when the message with the page is gone', () => {
    screen(true);
    const { result, rerender } = setup([answer('1', 'a')], false);
    act(() => result.current.cards.show('html:shop', 0));
    expect(result.current.open).not.toBeNull();
    rerender({ m: [], w: false });
    expect(result.current.open).toBeNull();
  });

  it('is not writing when an answer was cut off', () => {
    screen(true);
    const { result } = setup([answer('1', 'a', false)], false);
    act(() => result.current.cards.show('html:shop', 0));
    expect(result.current.open?.writing).toBe(false);
  });
});
