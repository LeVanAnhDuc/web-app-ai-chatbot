import { screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch, replace } = vi.hoisted(() => ({ apiFetch: vi.fn(), replace: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

import { ApiError } from '@/libs/api';
import { fakePlugins, installedOf } from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { PluginView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  replace.mockReset();
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});
afterEach(() => vi.restoreAllMocks());

const removeButton = () => screen.findByRole('button', { name: t.remove });

describe('PluginView', () => {
  it('shows the app with its tools', async () => {
    renderPage(<PluginView id="i-deepwiki" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'DeepWiki' })).toBeInTheDocument();
    expect(screen.getByText('mcp.deepwiki.com')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: t.tools })).toHaveTextContent('Tra tài liệu');
    expect(screen.getByRole('link', { name: t.title })).toHaveAttribute(
      'href',
      '/plugins?tab=installed',
    );
  });

  it('switches at once, and comes back when that fails', async () => {
    const error = vi.spyOn(toast, 'error');
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    const toggle = await screen.findByRole('switch', { name: 'Bật DeepWiki' });
    await user.click(toggle);
    await waitFor(() => expect(server.store.installed[0].enabled).toBe(false));
    expect(toggle).not.toBeChecked();

    server.store.onWrite = () => Promise.reject(new ApiError(500, null));
    await user.click(toggle);
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.INTERNAL));
    expect(toggle).not.toBeChecked();
  });

  it('asks before removing, then goes back to the installed apps', async () => {
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    await user.click(await removeButton());
    let dialog = await screen.findByRole('alertdialog', { name: t.removeTitle });
    expect(dialog).toHaveTextContent('DeepWiki');
    await user.click(within(dialog).getByRole('button', { name: t.cancel }));
    expect(server.store.installed).toHaveLength(1);
    await waitFor(async () => expect(await removeButton()).toHaveFocus());

    await user.click(await removeButton());
    dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: t.remove }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/plugins?tab=installed'));
    expect(server.store.installed).toEqual([]);
  });

  it('stays, with the dialog open, when it cannot be removed', async () => {
    const error = vi.spyOn(toast, 'error');
    server.store.onWrite = () => Promise.reject(new ApiError(0, null));
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    await user.click(await removeButton());
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: t.remove,
    });
    await user.click(confirm);
    await waitFor(() => expect(error).toHaveBeenCalledWith(messages.errors.NETWORK));
    expect(confirm).toBeEnabled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('an app that is no longer supported can only be removed', async () => {
    server.store.installed = [installedOf({ supported: false, description: '', host: '' })];
    renderPage(<PluginView id="i-deepwiki" />);
    expect(await screen.findByText(t.unsupported)).toBeInTheDocument();
    expect(await removeButton()).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: t.tools })).not.toBeInTheDocument();
  });

  it('says when the app is not there', async () => {
    renderPage(<PluginView id="nope" />);
    expect(await screen.findByRole('heading', { name: t.goneTitle })).toBeInTheDocument();
  });

  it('a failure is not "gone": it offers a retry', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = renderPage(<PluginView id="i-deepwiki" />);
    expect(await screen.findByText(t.oneLoadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByRole('heading', { name: 'DeepWiki' })).toBeInTheDocument();
  });
});
