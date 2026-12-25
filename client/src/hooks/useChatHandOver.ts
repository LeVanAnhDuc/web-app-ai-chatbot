'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/**
 * For a page whose chat puts `/c/<id>` in the address bar without a navigation. If that page
 * gets shown while the address bar says /c/<id> (a back/forward step onto such an entry,
 * where Next restores the tree of this page), it hands over to the real /c/<id> page
 * instead of showing an empty chat under another chat's URL.
 */
export function useChatHandOver(): void {
  const router = useRouter();

  useEffect(() => {
    function handOver() {
      const { pathname, search } = window.location;
      if (pathname.startsWith('/c/')) router.replace(pathname + search);
    }
    handOver();
    // A fragment link (a footnote `#`) fires popstate too, but it moves within the page
    // that is already shown: only a step onto another entry may hand over. Skip only when
    // path + search are unchanged since the last check AND the hash differs.
    let lastPath = window.location.pathname + window.location.search;
    let lastHash = window.location.hash;
    // Back/forward onto a rewritten entry while this page is already mounted: Next
    // restores its tree onto the same instance, so no remount happens. Defer so Next's own
    // popstate handling has run before the URL is read.
    let timer: ReturnType<typeof setTimeout> | undefined;
    function onPopState() {
      clearTimeout(timer);
      const path = window.location.pathname + window.location.search;
      const hash = window.location.hash;
      const hashOnly = path === lastPath && hash !== lastHash;
      lastPath = path;
      lastHash = hash;
      if (hashOnly) return;
      timer = setTimeout(handOver, 0);
    }
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      clearTimeout(timer);
    };
  }, [router]);
}
