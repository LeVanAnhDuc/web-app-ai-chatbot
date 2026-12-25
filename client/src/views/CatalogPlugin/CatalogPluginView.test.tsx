import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/locales/vi';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { fakePlugins } from '@/test/plugins';
import { renderPage } from '@/test/projects';
import { CatalogPluginView } from './index';

const t = messages.plugins;
let server: ReturnType<typeof fakePlugins>;

beforeEach(() => {
  server = fakePlugins();
  apiFetch.mockReset();
  apiFetch.mockImplementation(server.fetch);
});

describe('CatalogPluginView', () => {
  it('says what the app does, where it connects and where the data goes', async () => {
    renderPage(<CatalogPluginView id="context7" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Context7' })).toBeInTheDocument();
    expect(screen.getByText('mcp.context7.com')).toBeInTheDocument();
    expect(screen.getByText('AI tìm thư viện bạn đang hỏi.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Khi dùng, nội dung AI cần sẽ được gửi tới Context7, và dữ liệu Context7 trả về sẽ được gửi tới model bạn đang chọn.',
      ),
    ).toBeInTheDocument();
    const tools = screen.getByRole('region', { name: t.tools });
    expect(tools).toHaveTextContent('Tìm thư viện');
    expect(tools).toHaveTextContent(t.readOnly);
    expect(screen.getByRole('link', { name: t.title })).toHaveAttribute('href', '/plugins');
  });

  it('installs, then leads to the installed app', async () => {
    const { user } = renderPage(<CatalogPluginView id="context7" />);
    await user.click(await screen.findByRole('button', { name: 'Cài Context7' }));
    expect(await screen.findByText(t.installed)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.manage })).toHaveAttribute(
      'href',
      '/plugins/i-context7',
    );
  });

  it('says when there is no such app', async () => {
    renderPage(<CatalogPluginView id="nope" />);
    expect(await screen.findByRole('heading', { name: t.goneTitle })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.goneAction })).toHaveAttribute('href', '/plugins');
  });

  it('a failure is not "gone": it offers a retry', async () => {
    apiFetch.mockRejectedValueOnce(new ApiError(500, null));
    const { user } = renderPage(<CatalogPluginView id="context7" />);
    expect(await screen.findByText(t.oneLoadFailed)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: messages.settings.retry }));
    expect(await screen.findByRole('heading', { name: 'Context7' })).toBeInTheDocument();
  });
});
