import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { pushUrl, replaceUrl, useLeaveGuard } from './use-leave-guard';

// Real jsdom history: every test starts on /settings, reached from /start by way of /before.
// What counts is where the user ends up, so the location is asserted, never a spy.

const here = () => window.location.pathname + window.location.search;
/** History moves are asynchronous, and the guard may answer one with another. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
async function go(delta: number) {
  window.history.go(delta);
  await settle();
}

let link: HTMLAnchorElement;
let unmountPage: () => void;

/** The page's own reaction to a link: what next/link does, reduced to history. */
function follow(e: Event) {
  if (e.defaultPrevented) return;
  e.preventDefault();
  const { pathname, search } = e.currentTarget as HTMLAnchorElement;
  if (pathname + search === here()) return;
  window.history.pushState({ page: pathname }, '', pathname + search);
  if (pathname !== '/settings') unmountPage();
}

function mount(dirty = false) {
  const hook = renderHook(({ d }) => useLeaveGuard(d), { initialProps: { d: dirty } });
  unmountPage = hook.unmount;
  return {
    asking: () => hook.result.current.asking,
    stay: () => act(() => hook.result.current.stay()),
    leave: async () => {
      act(() => hook.result.current.leave());
      await settle();
    },
    setDirty: async (d: boolean) => {
      hook.rerender({ d });
      await settle();
    },
    unmount: hook.unmount,
  };
}

beforeEach(async () => {
  push.mockReset();
  window.history.pushState({ page: 'start' }, '', '/start');
  window.history.pushState({ page: 'before' }, '', '/before');
  window.history.pushState({ page: 'settings', tree: 'next' }, '', '/settings');
  link = document.createElement('a');
  link.href = '/c/a';
  link.addEventListener('click', follow);
  document.body.append(link);
});
afterEach(async () => {
  unmountPage();
  link.remove();
  await settle();
});

describe('back button', () => {
  it('is untouched while nothing is unsaved', async () => {
    const page = mount();
    await go(-1);
    expect(here()).toBe('/before');
    expect(page.asking()).toBe(false);
  });

  it('asks and stays on the page; "leave" goes to the page before', async () => {
    const page = mount();
    await page.setDirty(true);
    await go(-1);
    expect(page.asking()).toBe(true);
    expect(here()).toBe('/settings');
    await page.leave();
    expect(page.asking()).toBe(false);
    expect(here()).toBe('/before');
  });

  it('pressed again while the question is open, does not leave', async () => {
    const page = mount();
    await page.setDirty(true);
    await go(-1);
    await go(-1);
    await go(-1);
    expect(here()).toBe('/settings');
    expect(page.asking()).toBe(true);
    await page.leave();
    expect(here()).toBe('/before');
  });

  it('asks again after staying', async () => {
    const page = mount();
    await page.setDirty(true);
    await go(-1);
    page.stay();
    expect(page.asking()).toBe(false);
    await go(-1);
    expect(page.asking()).toBe(true);
    expect(here()).toBe('/settings');
  });

  it.each(['saved', 'reverted'])('takes one press once the text was %s', async () => {
    const page = mount();
    await page.setDirty(true);
    await page.setDirty(false);
    expect(here()).toBe('/settings');
    await go(-1);
    expect(page.asking()).toBe(false);
    expect(here()).toBe('/before');
  });

  it('survives saving and editing again in quick succession', async () => {
    const hook = renderHook(({ d }) => useLeaveGuard(d), { initialProps: { d: true } });
    unmountPage = hook.unmount;
    hook.rerender({ d: false });
    hook.rerender({ d: true });
    await settle();
    expect(hook.result.current.asking).toBe(false);
    await go(-1);
    expect(hook.result.current.asking).toBe(true);
    expect(here()).toBe('/settings');
  });

  it('a jump over several entries lands exactly where it was aimed', async () => {
    const page = mount();
    await page.setDirty(true);
    await go(-3);
    expect(here()).toBe('/start');
    expect(page.asking()).toBe(false);
  });

  it('a jump over several entries is not moved after a save either', async () => {
    const page = mount();
    await page.setDirty(true);
    await page.setDirty(false);
    await go(-2);
    expect(here()).toBe('/start');
  });

  it('forward to the leftover entry does not trap a later back', async () => {
    const page = mount();
    await page.setDirty(true);
    await page.setDirty(false);
    await go(1);
    await go(-1);
    expect(here()).toBe('/before');
  });

  it('a page mounted on its own leftover entry (a reload) steps off it', async () => {
    const first = mount();
    await first.setDirty(true);
    first.unmount();
    mount();
    await settle();
    expect(here()).toBe('/settings');
    await go(-1);
    expect(here()).toBe('/before');
  });

  it('keeps the state the router stored in the entry', async () => {
    const page = mount();
    await page.setDirty(true);
    expect(window.history.state).toMatchObject({ page: 'settings', tree: 'next' });
    await go(-1);
    expect(window.history.state).toMatchObject({ page: 'settings', tree: 'next' });
  });

  it('works after the tab in the URL was changed', async () => {
    const page = mount();
    await page.setDirty(true);
    replaceUrl('/settings?tab=skills');
    expect(here()).toBe('/settings?tab=skills');
    await go(-1);
    expect(page.asking()).toBe(true);
    await page.leave();
    expect(here()).toBe('/before');
  });
});

describe('links', () => {
  it('asks; "leave" follows the link and leaves no extra entry behind', async () => {
    const page = mount();
    await page.setDirty(true);
    fireEvent.click(link);
    expect(page.asking()).toBe(true);
    expect(here()).toBe('/settings');
    await page.leave();
    expect(here()).toBe('/c/a');
    await go(-1);
    expect(here()).toBe('/settings');
    await go(-1);
    expect(here()).toBe('/before');
  });

  it('after a save, a followed link leaves no extra entry behind either', async () => {
    const page = mount();
    await page.setDirty(true);
    await page.setDirty(false);
    fireEvent.click(link);
    expect(here()).toBe('/c/a');
    await go(-1);
    await go(-1);
    expect(here()).toBe('/before');
  });

  it('uses the router for a link that is gone by then (it was in a menu)', async () => {
    const page = mount();
    await page.setDirty(true);
    fireEvent.click(link);
    link.remove();
    await page.leave();
    expect(push).toHaveBeenCalledWith('/c/a');
  });

  it('does not ask on a link to the page itself, and stays on guard after it', async () => {
    const page = mount();
    await page.setDirty(true);
    link.href = '/settings';
    fireEvent.click(link);
    expect(page.asking()).toBe(false);
    // The router rewrites the state of the entry it navigates to.
    window.history.replaceState({ page: 'settings' }, '', '/settings');
    link.href = '/c/a';
    fireEvent.click(link);
    expect(page.asking()).toBe(true);
    page.stay();
    await go(-1);
    expect(page.asking()).toBe(true);
    expect(here()).toBe('/settings');
  });

  it('after a link to another tab of the page, one entry too many is taken off as well', async () => {
    const page = mount();
    await page.setDirty(true);
    link.href = '/settings?tab=skills';
    fireEvent.click(link);
    expect(here()).toBe('/settings?tab=skills');
    await page.setDirty(false);
    await go(-1);
    expect(here()).toBe('/before');
  });
});

describe('an attempt that does not leave the page', () => {
  it('has the guard back afterwards', async () => {
    const page = mount();
    await page.setDirty(true);
    // The link leads nowhere: its navigation never happens.
    link.removeEventListener('click', follow);
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    await page.leave();
    expect(here()).toBe('/settings');
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1100)));

    fireEvent.click(link);
    expect(page.asking()).toBe(true);
    page.stay();
    fireEvent.input(document.body);
    await go(-1);
    expect(page.asking()).toBe(true);
    expect(here()).toBe('/settings');
    expect(fireEvent(window, new Event('beforeunload', { cancelable: true }))).toBe(false);
  });
});

describe('pushUrl', () => {
  it('pages added with pushUrl lie under the same guard, and saving goes back past them', async () => {
    const page = mount(true);
    await settle();
    act(() => pushUrl('/settings?page=2'));
    act(() => pushUrl('/settings?page=3'));
    await go(-1);
    expect(here()).toBe('/settings?page=2');
    expect(page.asking()).toBe(false);
    await page.setDirty(false);
    expect(here()).toBe('/settings');
    await go(-1);
    expect(here()).toBe('/before');
  });
});
