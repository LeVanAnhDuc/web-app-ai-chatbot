import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Skill } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import { matchSkills, slashQuery, useDeleteSkill, useSaveSkill, useSkills } from './useSkills';
import { skillsKey } from '@/constants/queryKeys';

const skill = (name: string): Skill => ({
  id: `id-${name}`,
  name,
  description: `mô tả ${name}`,
  instructions: 'x',
});

beforeEach(() => {
  apiFetch.mockReset();
});

describe('slashQuery', () => {
  it.each([
    ['/', ''],
    ['/di', 'di'],
    ['/Di-2', 'di-2'],
    ['', null],
    ['a/di', null],
    [' /di', null],
    ['/di ', null],
    ['/di\n', null],
    ['/usr/bin/node chạy lỗi', null],
    ['/dịch', null],
  ])('%j -> %j', (text, expected) => {
    expect(slashQuery(text)).toBe(expected);
  });
});

describe('matchSkills', () => {
  it('keeps the names that start with the query', () => {
    const all = [skill('dich'), skill('dich-anh'), skill('review')];
    expect(matchSkills(all, 'dich').map((s) => s.name)).toEqual(['dich', 'dich-anh']);
    expect(matchSkills(all, '')).toHaveLength(3);
    expect(matchSkills(all, 'x')).toEqual([]);
  });
});

function setup(initial?: Skill[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  if (initial) qc.setQueryData(skillsKey, initial);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe('useSkills', () => {
  it('loads the list only when enabled', async () => {
    apiFetch.mockResolvedValue({ skills: [skill('dich')] });
    const { wrapper } = setup();
    const { result, rerender } = renderHook(({ on }) => useSkills(on), {
      wrapper,
      initialProps: { on: false },
    });
    expect(apiFetch).not.toHaveBeenCalled();
    rerender({ on: true });
    await waitFor(() => expect(result.current.data).toEqual([skill('dich')]));
    expect(apiFetch).toHaveBeenCalledWith('/skills');
  });
});

describe('useSaveSkill', () => {
  const draft = { name: 'review', description: 'd', instructions: 'i' };

  it('posts a new skill and puts it in the list by name', async () => {
    const { qc, wrapper } = setup([skill('dich'), skill('tomtat')]);
    apiFetch.mockResolvedValue({ skill: skill('review') });
    const { result } = renderHook(() => useSaveSkill(), { wrapper });
    await act(async () => {
      expect(await result.current(draft)).toEqual(skill('review'));
    });
    expect(apiFetch).toHaveBeenCalledWith('/skills', {
      method: 'POST',
      body: JSON.stringify(draft),
    });
    expect(qc.getQueryData<Skill[]>(skillsKey)?.map((s) => s.name)).toEqual([
      'dich',
      'review',
      'tomtat',
    ]);
  });

  it('patches an existing one in place', async () => {
    const old = skill('dich');
    const { qc, wrapper } = setup([old]);
    apiFetch.mockResolvedValue({ skill: { ...old, name: 'review' } });
    const { result } = renderHook(() => useSaveSkill(), { wrapper });
    await act(async () => void (await result.current(draft, old.id)));
    expect(apiFetch).toHaveBeenCalledWith(`/skills/${old.id}`, {
      method: 'PATCH',
      body: JSON.stringify(draft),
    });
    expect(qc.getQueryData(skillsKey)).toEqual([{ ...old, name: 'review' }]);
  });
});

describe('useDeleteSkill', () => {
  it('drops the row, also when it was already gone', async () => {
    const { qc, wrapper } = setup([skill('dich'), skill('review')]);
    const { result } = renderHook(() => useDeleteSkill(), { wrapper });
    apiFetch.mockResolvedValueOnce(undefined);
    await act(() => result.current(skill('dich').id));
    expect(qc.getQueryData(skillsKey)).toEqual([skill('review')]);
    apiFetch.mockRejectedValueOnce(new ApiError(404, { code: 'NOT_FOUND' }));
    await act(() => result.current(skill('review').id));
    expect(qc.getQueryData(skillsKey)).toEqual([]);
  });

  it('keeps the row and reports any other failure', async () => {
    const { qc, wrapper } = setup([skill('dich')]);
    apiFetch.mockRejectedValue(new ApiError(0, null));
    const { result } = renderHook(() => useDeleteSkill(), { wrapper });
    await expect(result.current(skill('dich').id)).rejects.toBeInstanceOf(ApiError);
    expect(qc.getQueryData(skillsKey)).toEqual([skill('dich')]);
  });
});
