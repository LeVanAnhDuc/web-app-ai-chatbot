'use client';

import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from './code-block';

// Safety (Review Focus 3): no `rehype-raw`, so raw HTML in a reply is rendered as text.
// react-markdown's default urlTransform already blanks javascript:/data:/vbscript: URLs;
// on top of that only absolute http(s)/mailto links become anchors, everything else is
// inert text (a blank or relative href opened in a new tab would load this app again).
// Remote images are never fetched (a model-written URL would leak the reader's IP).

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

function hastText(node: HastNode): string {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(hastText).join('');
}

function languageOf(code: HastNode | undefined): string | null {
  const classes = code?.properties?.className;
  if (!Array.isArray(classes)) return null;
  const match = classes.map(String).find((c) => c.startsWith('language-'));
  return match ? match.slice('language-'.length) : null;
}

const SAFE_HREF = /^(https?:|mailto:)/i;

const components: Components = {
  a({ href, children }) {
    if (!href || !SAFE_HREF.test(href)) return <span>{children}</span>;
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary underline underline-offset-2"
      >
        {children}
      </a>
    );
  },
  img({ alt }) {
    return <span>{alt}</span>;
  },
  pre({ node, children }) {
    const root = node as HastNode | undefined;
    const code = root?.children?.find((c) => c.tagName === 'code');
    return (
      <CodeBlock language={languageOf(code)} code={code ? hastText(code) : ''}>
        {children}
      </CodeBlock>
    );
  },
  code({ className, children }) {
    // Fenced code keeps the highlight classes; inline code gets the chip style.
    const block = typeof className === 'string' && /(^|\s)(hljs|language-)/.test(className);
    return block ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="bg-background rounded-sm px-1.5 py-0.5 font-mono text-[0.875em]">
        {children}
      </code>
    );
  },
  p: ({ children }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="my-3 list-decimal space-y-1 pl-6">{children}</ol>,
  h1: ({ children }) => <h2 className="mt-5 mb-2 text-lg font-semibold">{children}</h2>,
  h2: ({ children }) => <h3 className="mt-5 mb-2 text-lg font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-4 mb-2 font-semibold">{children}</h4>,
  h4: ({ children }) => <h5 className="mt-4 mb-2 font-semibold">{children}</h5>,
  h5: ({ children }) => <h6 className="mt-4 mb-2 font-semibold">{children}</h6>,
  h6: ({ children }) => <h6 className="mt-4 mb-2 font-semibold">{children}</h6>,
  blockquote: ({ children }) => (
    <blockquote className="text-muted-foreground my-3 border-l-2 pl-4">{children}</blockquote>
  ),
  hr: () => <hr className="my-4" />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="bg-background border px-3 py-2 text-left font-medium">{children}</th>
  ),
  td: ({ children }) => <td className="border px-3 py-2">{children}</td>,
};

const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS: React.ComponentProps<typeof ReactMarkdown>['rehypePlugins'] = [
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
];

/** Markdown for assistant replies. Memoised: a stream re-renders it once per token. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="max-w-[72ch] break-words">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
