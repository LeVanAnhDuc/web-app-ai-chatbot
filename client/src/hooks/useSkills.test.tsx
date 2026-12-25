import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { InstalledPlugin, Skill } from '@ai-chatbot/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/libs/api', async (orig) => ({
  ...(await orig<typeof import('@/libs/api')>()),
  apiFetch,
}));

import { ApiError } from '@/libs/api';
import {
  findSkill,
  isAppSkill,
  matchSkills,
  slashQuery,
  useCallableSkills,
  useDeleteSkill,
  useSaveSkill,
  useSkills,
} from './useSkills';
import { skillsKey } from '@/constants/queryKeys';
import { installedOf } from '@/test/plugins';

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
    ['/notion:', 'notion:'],
    ['/Notion:tom-tat', 'notion:tom-tat'],
    ['/notion:tom ', null],
    ['/a:b:c', null],
    ['/https://x', null],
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

  it('finds a skill of an app by the start of its id or of the part after the colon', () => {
    const all = [skill('tomtat'), skill('notion:tom-tat'), skill('notion:tim-tai-lieu')];
    const names = (query: string) => matchSkills(all, query).map((s) => s.name);
    expect(names('tom')).toEqual(['tomtat', 'notion:tom-tat']);
    expect(names('not')).toEqual(['notion:tom-tat', 'notion:tim-tai-lieu']);
    expect(names('notion:ti')).toEqual(['notion:tim-tai-lieu']);
    expect(names('tat')).toEqual([]);
    expect(names(':tom')).toEqual([]);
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

describe('the skills of apps', () => {
  const NOTION = installedOf({
    id: 'i-notion',
    catalogId: 'notion',
    name: 'Notion',
    skills: [{ id: 'notion:tom-tat', description: 'Tóm tắt' }],
  });
  const OFF = installedOf({
    enabled: false,
    skills: [{ id: 'deepwiki:hoi-repo', description: 'Hỏi' }],
  });
  const serve = (skills: Skill[], plugins: InstalledPlugin[]) =>
    apiFetch.mockImplementation(async (path: string) =>
      path === '/plugins' ? { plugins } : { skills },
    );

  it('are told from own ones by the colon', () => {
    expect(isAppSkill({ id: 'notion:tom-tat' })).toBe(true);
    expect(isAppSkill({ id: '3f0c6a3e-1111-4222-8333-444455556666' })).toBe(false);
  });

  it('come after the own ones, only from apps that are on', async () => {
    serve([skill('dich')], [OFF, NOTION]);
    const { wrapper } = setup();
    const { result } = renderHook(() => useCallableSkills({ enabled: true, withApps: true }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.skills.map((s) => s.name)).toEqual(['dich', 'notion:tom-tat']);
    expect(result.current.failed).toBeNull();
  });

  it('are neither asked for nor taken from the cache without apps', async () => {
    serve([skill('dich')], [NOTION]);
    const { wrapper } = setup();
    const { result, rerender } = renderHook(
      ({ withApps }) => useCallableSkills({ enabled: true, withApps }),
      { wrapper, initialProps: { withApps: false } },
    );
    await waitFor(() => expect(result.current.skills).toHaveLength(1));
    expect(apiFetch).not.toHaveBeenCalledWith('/plugins');
    rerender({ withApps: true });
    await waitFor(() => expect(result.current.skills).toHaveLength(2));
    rerender({ withApps: false });
    expect(result.current.skills.map((s) => s.name)).toEqual(['dich']);
  });

  it('findSkill looks where the name belongs', async () => {
    serve([skill('dich')], [OFF, NOTION]);
    const { qc } = setup();
    expect(await findSkill(qc, 'notion:tom-tat')).toEqual({
      id: 'notion:tom-tat',
      name: 'notion:tom-tat',
    });
    expect(apiFetch).not.toHaveBeenCalledWith('/skills');
    expect(await findSkill(qc, 'dich')).toEqual({ id: 'id-dich', name: 'dich' });
    expect(await findSkill(qc, 'deepwiki:hoi-repo')).toBeNull();
    expect(await findSkill(qc, 'khac')).toBeNull();
    apiFetch.mockRejectedValue(new ApiError(0, null));
    expect(await findSkill(setup().qc, 'notion:tom-tat')).toBeNull();
  });
});
