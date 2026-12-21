import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ModelInfo } from '@ai-chatbot/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api', () => ({ apiFetch }));

import { MODEL_STORAGE_KEY, useModels, useSelectedModel } from './models';

const A: ModelInfo = {
  id: 'gemini-flash-lite',
  provider: 'gemini',
  label: 'Gemini Flash Lite',
  descriptionKey: 'gemini-flash-lite',
};
const B: ModelInfo = {
  id: 'nemotron-lightning',
  provider: 'openrouter',
  label: 'Nemotron',
  descriptionKey: 'nemotron-lightning',
};

beforeEach(() => {
  localStorage.clear();
  apiFetch.mockReset();
});
afterEach(cleanup);

describe('useModels', () => {
  it('loads once and becomes ready', async () => {
    apiFetch.mockResolvedValue({ models: [A, B] });
    const { result } = renderHook(() => useModels());
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.models).toEqual([A, B]);
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith('/models');
  });

  it('reports error and retry reloads', async () => {
    apiFetch.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ models: [A] });
    const { result } = renderHook(() => useModels());
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.models).toEqual([A]);
  });
});

describe('useSelectedModel', () => {
  it('uses the stored id when offered', () => {
    localStorage.setItem(MODEL_STORAGE_KEY, B.id);
    const { result } = renderHook(() => useSelectedModel([A, B]));
    expect(result.current[0]).toEqual(B);
  });

  it('falls back to the first model and rewrites storage when the stored id is gone', async () => {
    localStorage.setItem(MODEL_STORAGE_KEY, 'dead-model');
    const { result } = renderHook(() => useSelectedModel([A, B]));
    expect(result.current[0]).toEqual(A);
    await waitFor(() => expect(localStorage.getItem(MODEL_STORAGE_KEY)).toBe(A.id));
  });

  it('defaults to the first model when nothing is stored', () => {
    const { result } = renderHook(() => useSelectedModel([A, B]));
    expect(result.current[0]).toEqual(A);
  });

  it('returns null for an empty list and leaves storage alone', () => {
    localStorage.setItem(MODEL_STORAGE_KEY, B.id);
    const { result } = renderHook(() => useSelectedModel([]));
    expect(result.current[0]).toBeNull();
    expect(localStorage.getItem(MODEL_STORAGE_KEY)).toBe(B.id);
  });

  it('select persists and updates', () => {
    const { result } = renderHook(() => useSelectedModel([A, B]));
    act(() => result.current[1](B.id));
    expect(result.current[0]).toEqual(B);
    expect(localStorage.getItem(MODEL_STORAGE_KEY)).toBe(B.id);
  });

  it('survives unavailable storage', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = renderHook(() => useSelectedModel([A, B]));
    expect(result.current[0]).toEqual(A);
    spy.mockRestore();
  });
});
