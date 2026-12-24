import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import type { ModelUsage, UsageHistory } from '@ai-chatbot/shared';
import messages from '@/messages/vi.json';

export function renderIntl(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

export function model(over: Partial<ModelUsage> = {}): ModelUsage {
  return {
    modelId: 'g',
    label: 'Gemini Flash',
    provider: 'gemini',
    used: 31000,
    limit: 50000,
    turns: 18,
    ...over,
  };
}

/** 30 UTC days ending 2026-12-24; the last two have usage unless `empty`. */
export function history(empty = false): UsageHistory {
  const days = Array.from({ length: 30 }, (_, i) => ({
    day: new Date(Date.UTC(2026, 10, 25 + i)).toISOString().slice(0, 10),
    models: [] as UsageHistory['days'][number]['models'],
  }));
  if (!empty) {
    days[28].models = [{ modelId: 'g', tokens: 1000, turns: 2 }];
    days[29].models = [
      { modelId: 'g', tokens: 30000, turns: 4 },
      { modelId: 'x', tokens: 1, turns: 1 },
    ];
  }
  return {
    days,
    models: [
      { modelId: 'g', label: 'Gemini Flash', provider: 'gemini' },
      { modelId: 'x', label: 'Model cũ', provider: null },
    ],
  };
}
