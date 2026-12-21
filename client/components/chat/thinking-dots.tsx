/**
 * Three pulsing dots shown only before the first token. Decorative: the "{model} đang trả
 * lời…" status line next to it carries the meaning, and it is also the static fallback
 * under prefers-reduced-motion (dots hidden, no pulse).
 */
export function ThinkingDots() {
  return (
    <span
      data-thinking-dots
      aria-hidden="true"
      className="inline-flex h-[26px] items-center gap-1 motion-reduce:hidden"
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="bg-muted-foreground size-1.5 rounded-full"
          style={{ animation: `typing-dot 1.2s ease-in-out ${i * 0.16}s infinite` }}
        />
      ))}
    </span>
  );
}
