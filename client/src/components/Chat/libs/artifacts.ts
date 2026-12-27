import { groupPages, type PageBlock, type PageEdit, type PageGroup } from '@ai-chatbot/shared';
import type { ChatMessage } from '@/libs/chatTransport';
import { answerBlocks } from './messageText';

/** All versions of one page in a conversation, oldest first. */
export type Artifact = PageGroup;

/** The pages in the answers, and what the user made of them. */
export function collectArtifacts(messages: ChatMessage[], edits?: PageEdit[]): Artifact[] {
  return groupPages(
    // Every message has its place in the order; only answers have pages.
    messages.map((message) => ({
      id: message.id,
      texts:
        message.role === 'assistant'
          ? answerBlocks(message).flatMap((b) => (b.kind === 'text' ? [b.text] : []))
          : [],
    })),
    edits,
  );
}

/**
 * The page a code block shows: which artifact, and the place of its version. The same code may
 * be written again later, so the version of the answer `messageId` comes first.
 */
export function locateArtifact(
  artifacts: Artifact[],
  code: string,
  messageId?: string,
): { artifact: Artifact; version: number } | null {
  const wanted = code.replace(/\n$/, '');
  const isIt = (v: Artifact['versions'][number]) => v.code.replace(/\n$/, '') === wanted;
  let other: { artifact: Artifact; version: number } | null = null;
  for (const artifact of artifacts) {
    const own = artifact.versions.findIndex(
      (v) => v.messageId === messageId && v.editId === undefined && isIt(v),
    );
    if (own !== -1) return { artifact, version: own };
    const version = artifact.versions.findLastIndex(isIt);
    if (version !== -1) other ??= { artifact, version };
  }
  return other;
}

/** The newest version the user made of this one, or the place of the version itself. */
export function newestEdit({ versions }: Artifact, version: number): number {
  const { messageId } = versions[version]!;
  const at = versions.findLastIndex((v) => v.editId !== undefined && v.messageId === messageId);
  return Math.max(at, version);
}

/** Where a page may load scripts, styles and fonts from. The system prompt names the same hosts. */
const PAGE_HOSTS = [
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net',
  'https://cdnjs.cloudflare.com',
  'https://unpkg.com',
].join(' ');

/**
 * A page may make no requests, send no forms and show no picture from elsewhere, whose address
 * could carry what it knows. Hints such as `preconnect` are not covered by any policy, so a name
 * can still be looked up (ADR-0024). The frame has an origin of its own besides.
 */
const POLICY = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' blob: ${PAGE_HOSTS}`,
  `style-src 'unsafe-inline' https://fonts.googleapis.com ${PAGE_HOSTS}`,
  `font-src data: https://fonts.gstatic.com ${PAGE_HOSTS}`,
  'img-src data: blob:',
  'media-src data: blob:',
  'worker-src blob:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  // Not known to every browser; the helpers take the constructors away as well.
  "webrtc 'block'",
].join('; ');

/**
 * Runs before the page. Without an origin the browser refuses it a storage, and many pages stop
 * at that error: they get one that lasts as long as the frame. Links would leave the page, which
 * is blocked and shows an error instead of it; those within the page are followed here, because
 * their address is taken for one of this app.
 */
const HELPERS = `(() => {
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) {
    Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });
  }
  for (const name of ['localStorage', 'sessionStorage']) {
    const data = new Map();
    const storage = {
      getItem: (key) => data.get(String(key)) ?? null,
      setItem: (key, value) => void data.set(String(key), String(value)),
      removeItem: (key) => void data.delete(String(key)),
      clear: () => data.clear(),
      key: (index) => [...data.keys()][index] ?? null,
      get length() { return data.size; },
    };
    Object.defineProperty(window, name, { value: storage, configurable: true });
  }
  addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href]');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href') ?? '';
    if (href === '#' || href === '#top') scrollTo({ top: 0, behavior: 'smooth' });
    else if (href.startsWith('#')) {
      document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: 'smooth' });
    }
  });
})();`;

const HEAD =
  '<!doctype html><meta charset="utf-8">' +
  `<meta http-equiv="Content-Security-Policy" content="${POLICY}">` +
  '<meta http-equiv="x-dns-prefetch-control" content="off">' +
  `<script>${HELPERS}</script>`;

const DRAWING_STYLE =
  '<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;padding:16px;box-sizing:border-box}svg{max-width:100%;max-height:100%}</style>';

/** What the frame is given: ours comes first, so nothing of the page runs without the policy. */
export function previewDocument(kind: PageBlock['kind'], code: string): string {
  if (kind === 'svg')
    return HEAD + DRAWING_STYLE + code.replace(/<\?xml[^>]*>|<!doctype[^>]*>/gi, '');
  return HEAD + code.replace(/<!doctype[^>]*>/i, '');
}

/** A name for the downloaded file: letters and digits of the title. */
export function fileName({ kind, title }: Pick<Artifact, 'kind' | 'title'>): string {
  const base = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `${base || (kind === 'svg' ? 'hinh' : 'trang')}.${kind}`;
}
