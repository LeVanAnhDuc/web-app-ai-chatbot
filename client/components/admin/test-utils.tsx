import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import messages from '@/messages/vi.json';

export function renderAdmin(node: () => ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => (
    <NextIntlClientProvider locale="vi" messages={messages}>
      <QueryClientProvider client={qc}>{node()}</QueryClientProvider>
    </NextIntlClientProvider>
  );
  const view = render(page());
  return {
    ...view,
    qc,
    update: () => view.rerender(page()),
    user: userEvent.setup({ delay: null }),
  };
}

const urlReaders = new Set<() => void>();
const urlChanged = () => urlReaders.forEach((read) => read());
for (const name of ['pushState', 'replaceState'] as const) {
  const native = window.history[name].bind(window.history);
  window.history[name] = (...args) => {
    native(...args);
    urlChanged();
  };
}
window.addEventListener('popstate', urlChanged);

function subscribe(read: () => void) {
  urlReaders.add(read);
  return () => urlReaders.delete(read);
}

/** Stands in for `useSearchParams`: follows the native history calls, as the App Router does. */
export function useUrlParams(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return useMemo(() => new URLSearchParams(search), [search]);
}
