import type { ReactNode } from 'react';
import type { SearchMatches } from '@ai-chatbot/shared';

/** `text` with the matching ranges emphasised. Built from nodes: user text is never HTML. */
export function Highlight({ text, matches }: { text: string; matches: SearchMatches }) {
  const nodes: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of matches) {
    // A range that does not fit the text is dropped; the text itself always shows whole.
    if (start < at || end <= start || end > text.length) continue;
    nodes.push(
      text.slice(at, start),
      <mark key={start} className="text-foreground bg-transparent font-semibold">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  return (
    <>
      {nodes}
      {text.slice(at)}
    </>
  );
}
