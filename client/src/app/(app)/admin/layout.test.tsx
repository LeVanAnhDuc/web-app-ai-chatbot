import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCurrentUser, notFound } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('@/requests/server', () => ({ getCurrentUser }));
vi.mock('next/navigation', () => ({ notFound }));

import { SessionGate } from '@/layouts/SessionGate';
import AdminLayout from '@/app/(app)/admin/layout';

const layout = () => AdminLayout({ children: 'admin page' });

beforeEach(() => {
  getCurrentUser.mockReset();
  notFound.mockClear();
});

describe('/admin layout', () => {
  it('is a 404 for an account that is not an admin', async () => {
    getCurrentUser.mockResolvedValue({
      id: '1',
      email: 'a@b.co',
      role: 'user',
    });
    await expect(layout()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('renders the page for an admin', async () => {
    getCurrentUser.mockResolvedValue({
      id: '1',
      email: 'a@b.co',
      role: 'admin',
    });
    await expect(layout()).resolves.toMatchObject({
      props: { area: 'admin', children: 'admin page' },
    });
  });

  it('asks for the session again when it has run out', async () => {
    getCurrentUser.mockResolvedValue(null);
    await expect(layout()).resolves.toMatchObject({ type: SessionGate });
    expect(notFound).not.toHaveBeenCalled();
  });
});
