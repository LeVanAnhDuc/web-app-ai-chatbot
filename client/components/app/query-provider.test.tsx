import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { StrictMode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryProvider } from './query-provider';

let seen: QueryClient | undefined;
function Probe({ onClient }: { onClient: (c: QueryClient) => void }) {
  const client = useQueryClient();
  useEffect(() => {
    onClient(client);
  });
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  seen = undefined;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('QueryProvider', () => {
  it('clears the cache once it really unmounts (Review Focus 3)', () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear');
    const { unmount } = render(
      <QueryProvider>
        <Probe
          onClient={(c) => {
            seen = c;
          }}
        />
      </QueryProvider>,
    );
    expect(clear).not.toHaveBeenCalled();
    unmount();
    act(() => {
      vi.runAllTimers();
    });
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('keeps refetch-on-focus on (the history list relies on it, design.md)', () => {
    render(
      <QueryProvider>
        <Probe
          onClient={(c) => {
            seen = c;
          }}
        />
      </QueryProvider>,
    );
    expect(seen!.getDefaultOptions().queries?.refetchOnWindowFocus).not.toBe(false);
  });

  it("does not wipe a live tab's cache on React StrictMode's dev remount", () => {
    const clear = vi.spyOn(QueryClient.prototype, 'clear');
    render(
      <StrictMode>
        <QueryProvider>
          <Probe
            onClient={(c) => {
              seen = c;
            }}
          />
        </QueryProvider>
      </StrictMode>,
    );
    seen!.setQueryData(['conversations'], { kept: true });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(clear).not.toHaveBeenCalled();
    expect(seen!.getQueryData(['conversations'])).toEqual({ kept: true });
  });
});
