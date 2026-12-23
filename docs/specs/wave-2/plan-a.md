# Wave 2 · A · Search and sidebar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one implementer per group, in its own worktree; an independent reviewer checks the whole branch). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find a conversation by its name or by any message in it, without typing accents, and give the sidebar a thin edge scrollbar.

**Architecture:** A pure normaliser in the server writes accent-free copies into indexed columns and normalises the query the same way. A new `search` module returns one flat, kind-ordered, cursor-paged list; the client shows it in a dialog.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 18, AI SDK 7, Next.js 16, React 19, Tailwind 4, TanStack Query 5, radix-ui, next-intl, vitest.

**Spec:** `docs/specs/wave-2/design.md` (sections marked A, plus §2, §3, §4, §8, §9). Read `docs/03-design/invariants.md` and `docs/design-system/ai-chatbot/MASTER.md` first. Approved mockup: `.superpowers/brainstorm/1701-1798035083/content/wave2-v6.html` in the main checkout.

## Global Constraints

- Branch `feat/search`, worktree `.worktrees/search/`, branched from the freshest `origin/main`. Never touch `main`, another worktree, or the databases `aichatbot` / `aichatbot_test`.
- Own environment: server `:5410`, client `:3410` (`next dev -p 3410`), databases `aichatbot_w1` and `aichatbot_w1_test`. Copy the main checkout's `server/.env`, change `PORT`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_TEST`; client `.env.local` points at `:5410`. Never print or commit env values.
- Migrations only add; a merged migration is never edited.
- `userId` comes from the access token; another user's id answers `404`. Every new endpoint has a cross-user e2e test and a 401 test.
- Every visible string is in `client/messages/vi.json`, Vietnamese, sentence case. Colours, type, spacing from `MASTER.md`; Lucide icons; touch targets at least 44px; visible focus; `prefers-reduced-motion` respected.
- Never log message, instruction or skill text (NFR-SEC-02). Provider models are always mocked in tests.
- Before using a library API not already used in this repo, check its current docs or its installed types.
- TDD: failing test, see it fail, implement, see it pass, commit. Conventional Commits, English subject; the body explains why. Do not bypass husky.

## Review Focus

- Text stored in decomposed Unicode (NFD, common from macOS): highlight ranges still cover whole visible letters. (Task 1)
- A query of only spaces or one character: no request is sent and recents stay visible. (Task 3)
- A slow answer for an earlier query arriving after a newer one: it is never shown. (Task 3)
- Matching text far inside a 20 000-character message: the snippet shows it, not the message start. (Task 1)
- Renaming a conversation and then searching the old name: no hit; the new name hits. (Task 2)

---

### Task 1: Normaliser and snippet

**Files:** Create `server/src/search/normalize.ts`, `server/src/search/snippet.ts`, each with a `.spec.ts`.

**Interfaces — Produces:**
- `normalizeSearch(text: string): string` — NFD, drop U+0300–U+036F, `đ/Đ→d`, lower case.
- `searchTerms(q: string): string[]` — normalised, split on whitespace, unique, at most 8.
- `findMatches(text: string, terms: string[]): [number, number][]` — UTF-16 ranges in the original text, sorted, overlaps merged.
- `makeSnippet(text: string, terms: string[], size = 120): { text: string; matches: [number, number][] }` — window holding the most distinct terms, whitespace collapsed, `…` where cut, never cutting a surrogate pair or a combining sequence; ranges index into the returned text.

- [ ] **Step 1: Failing tests** — `normalizeSearch('Cấu hình Đường ĐI') === 'cau hinh duong di'`; the NFC and NFD forms give the same result; `searchTerms('  Cau  cau HINH ')` is `['cau','hinh']`; for both forms of `'Cấu hình React'` with `['cau']`, slicing by the range and applying `.normalize('NFC')` gives `'Cấu'`; overlapping terms `['react','act']` give one range; a term placed at offset 15 000 of a 20 000-character text appears in the snippet; emoji beside the cut stays whole.
- [ ] **Step 2:** `pnpm --filter @ai-chatbot/server test normalize snippet` → FAIL.
- [ ] **Step 3:** Implement. Build the normalised string per code point while recording each output unit's original start and end, then search in the normalised string and map back.
- [ ] **Step 4:** Same command → PASS. **Step 5:** Commit `feat(search): accent-free normaliser and snippet`.

### Task 2: Columns, backfill and `GET /search`

**Files:** Modify `server/prisma/schema.prisma`, `server/src/conversations/conversations.service.ts` (every title and message write), `server/src/app.module.ts`, `shared/src/chat.ts`. Create migration `add_search`, `server/src/search/{search.module,search.controller,search.service,search-cursor}.ts`, `server/src/search/dto/search-query.dto.ts`, `server/test/search.e2e-spec.ts`.

**Interfaces — Produces (shared):**
```ts
export type SearchHit =
  | { kind: 'title'; id: string; title: string; lastMessageAt: string; matches: [number, number][] }
  | { kind: 'message'; id: string; title: string; lastMessageAt: string; messageId: string;
      role: 'user' | 'assistant'; snippet: string; matches: [number, number][] };
export interface SearchPage { items: SearchHit[]; nextCursor: string | null }
export const SEARCH_QUERY_MIN = 2; export const SEARCH_QUERY_MAX = 100;
```
Group D adds `kind: 'project'` before `title`; keep the cursor's kind extensible.

- [ ] **Step 1: Failing e2e tests** — `cau hinh react` finds title "Cấu hình ESLint cho React" and a message holding both words in another order; words split over two messages do not match; `100%` and `a_b` match literally; a conversation matching by title and message appears once, as `title`; several matching messages → the newest; 25 hits page as 20 + 5 across the kind boundary with no duplicate, also when a conversation is created between pages; rename updates hits; a regenerated answer's old text no longer hits; B never sees A's rows; 401 without a cookie; `q` of 1 or 101 characters, bad cursor, `limit=101` → 400.
- [ ] **Step 2: Backfill test** — apply the migration SQL's update statement to rows inserted with empty search columns; the columns equal `normalizeSearch` of their text for accented Vietnamese samples.
- [ ] **Step 3:** `pnpm --filter @ai-chatbot/server test:e2e search` → FAIL.
- [ ] **Step 4:** Implement. Migration: `CREATE EXTENSION IF NOT EXISTS pg_trgm`; `titleSearch`, `searchText` `text NOT NULL DEFAULT ''`; backfill with `normalize(…, NFD)` + `regexp_replace`; GIN `gin_trgm_ops` indexes. Page: title hits, then message hits fill the rest, in one query per kind (newest matching message through `LATERAL`, no N+1). Bind every value; escape `%`, `_`, `\`.
- [ ] **Step 5:** Same command → PASS, and the existing suites still pass. **Step 6:** Commit `feat(search): search conversations by name and message`.

### Task 3: Search dialog, sidebar row, thin scrollbar

**Files:** Create `client/components/ui/dialog.tsx` (shadcn), `client/components/app/search-dialog.tsx`, `client/components/app/highlight.tsx`, `client/lib/search.ts`, tests beside them. Modify `client/components/app/{sidebar,app-shell}.tsx`, `client/app/globals.css`, `client/messages/vi.json`.

**Interfaces — Produces:** `useSearch(q: string)` (infinite query, key `['search', q]`, enabled from 2 characters) · `<Highlight text matches />` (React nodes, never `innerHTML`) · `<SearchDialog open onOpenChange onNavigate />` · CSS class `scrollbar-thin` (6px; WebKit pseudo-elements, `scrollbar-width: thin` only where those are unsupported).

- [ ] **Step 1: Failing tests** — "Tìm kiếm" row under "Cuộc chat mới" opens the dialog with the input focused; empty input lists 8 recents under "Gần đây"; typing sends one request 250ms after the last key; a late answer for an old query is not rendered; headings "Tên cuộc chat" and "Trong tin nhắn"; message rows start with "Bạn:" or "AI:"; ↑ ↓ move the active option (`aria-activedescendant`), Enter opens it, IME Enter does not; a message hit goes to `/c/<id>?m=<messageId>`, a title hit to `/c/<id>`; Esc returns focus to the row; states loading, "Không tìm thấy cuộc chat nào có “…”", error with "Thử lại"; on phones opening a result also closes the drawer.
- [ ] **Step 2:** `pnpm --filter @ai-chatbot/client test search sidebar` → FAIL.
- [ ] **Step 3:** Implement: 720×560 centred from 700px, full screen below. The list keeps an 8px left gutter and the scrollbar sits in the right 8px at the very edge.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(search): search dialog and thin sidebar scrollbar`.

### Task 4: Look, document, verify

- [ ] **Step 1:** Run server and client on this group's ports. With Playwright MCP at 375 / 768 / 1024 / 1440 check: sidebar with 40 conversations, dialog in every state, keyboard only, drawer on the phone. Compare with the mockup; fix divergences or list them in the PR body.
- [ ] **Step 2:** Docs in the same branch: `scope.md` FR-12 → `xong` (note: project names arrive with FR-18), `glossary.md`, `architecture.md` (module `search`), `nfr.md` PII table, `MASTER.md` (sidebar rows, scrollbar, dialog), README `## Features`. Add `docs/decisions/0007-search-normalized-columns-trigram.md` from `_template.md` and its row in `docs/decisions/README.md`; sync changed headers into `docs/README.md`. Deliberate shortcuts go to `backlog.md` §Nợ kỹ thuật.
- [ ] **Step 3:** `pnpm test && pnpm --filter @ai-chatbot/server test:e2e && pnpm lint && pnpm type-check && pnpm build`. Expected: all pass, no e2e suite skipped.
- [ ] **Step 4:** Commit `docs: wave 2 group A scope, decision and features`.
