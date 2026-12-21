'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ModelInfo } from '@ai-chatbot/shared';
import { apiFetch } from '@/lib/api';

export const MODEL_STORAGE_KEY = 'ai-chatbot:model';

function readStored(): string | null {
  try {
    return localStorage.getItem(MODEL_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(id: string): void {
  try {
    localStorage.setItem(MODEL_STORAGE_KEY, id);
  } catch {
    // Storage blocked (private mode, quota): the choice just won't persist.
  }
}

export function useModels(): {
  models: ModelInfo[];
  status: 'loading' | 'ready' | 'error';
  retry: () => void;
} {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ models: ModelInfo[] }>('/models')
      .then((res) => {
        if (cancelled) return;
        setModels(res.models);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus('loading');
    setAttempt((n) => n + 1);
  }, []);

  return { models, status, retry };
}

/**
 * The remembered model, or the first offered one when the remembered id is gone
 * (never a dead id: callers send `selected.id`). Storage is only rewritten when a
 * remembered id turned out to be dead.
 */
export function useSelectedModel(models: ModelInfo[]): [ModelInfo | null, (id: string) => void] {
  const [storedId, setStoredId] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : readStored(),
  );

  const selected = models.find((m) => m.id === storedId) ?? models[0] ?? null;

  // Reset a dead id in state during render (React's derived-state pattern) so the
  // selection cannot flip back to it if that model reappears in a later list.
  if (selected && storedId !== null && selected.id !== storedId) {
    setStoredId(selected.id);
  }

  const selectedId = selected?.id ?? null;
  useEffect(() => {
    const remembered = readStored();
    if (selectedId !== null && remembered !== null && remembered !== selectedId) {
      writeStored(selectedId);
    }
  }, [selectedId]);

  const select = useCallback((id: string) => {
    writeStored(id);
    setStoredId(id);
  }, []);

  return [selected, select];
}
