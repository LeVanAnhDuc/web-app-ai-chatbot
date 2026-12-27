'use client';

import { isValidElement, memo, useContext, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { AnswerIdContext, ArtifactCardsContext } from '../../libs/artifactCards';
import { ArtifactCard } from '../ArtifactCard';
import { CodeBlock } from '../CodeBlock';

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

/** A page that can be opened is a card, any other block its code. */
function Fence({
  language,
  code,
  children,
}: {
  language: string | null;
  code: string;
  children: ReactNode;
}) {
  const cards = useContext(ArtifactCardsContext);
  const answerId = useContext(AnswerIdContext);
  const found = cards?.locate(code, answerId);
  if (cards && found) {
    return (
      <ArtifactCard
        {...found}
        writing={cards.isWriting(code)}
        isUnsaved={cards.isUnsaved}
        visitor={cards.visitor}
        onShow={cards.show}
      />
    );
  }
  return (
    <CodeBlock language={language} code={code}>
      {children}
    </CodeBlock>
  );
}

const SAFE_HREF = /^(https?:|mailto:)/i;

const components: Components = {
  a({ href, children }) {
    // In-page anchors (GFM footnotes) stay plain links in the same tab.
    if (href?.startsWith('#')) return <a href={href}>{children}</a>;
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
    // The code inside a <pre> is a block, whatever its classes: render it here, so the
    // inline-code chip below never applies to a fence (e.g. one without a language).
    const inner = isValidElement<{ className?: string; children?: ReactNode }>(children)
      ? children.props
      : null;
    return (
      <Fence language={languageOf(code)} code={code ? hastText(code) : ''}>
        <code className={inner?.className}>{inner?.children}</code>
      </Fence>
    );
  },
  // Only reached for inline code: fences are rendered by `pre` above.
  code: ({ children }) => (
    <code className="bg-background rounded-sm px-1.5 py-0.5 font-mono text-[0.875em]">
      {children}
    </code>
  ),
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
  // Unknown languages are not errors here (rehype-highlight only reports a message).
  [rehypeHighlight, { detect: false }],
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
