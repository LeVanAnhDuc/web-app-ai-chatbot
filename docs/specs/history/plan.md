# Phần 3 · Lịch sử chat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sidebar lists the user's conversations (newest activity first, grouped by local day, loaded in pages), opens them, renames them in place and deletes them with confirmation.

**Architecture:** Three endpoints added to the part-2 `conversations` module (cursor list, patch title, delete). Client keeps the list in TanStack Query (`useInfiniteQuery`) and hooks it to part 2's `ChatView` seams and `useConversationTitle`.

**Tech Stack:** as parts 1–2, plus `@tanstack/react-query`, shadcn `dropdown-menu`, `alert-dialog`, `sonner`.

**Spec:** `docs/specs/history/design.md` (+ `docs/specs/chat/design.md` §5.1/§5.4, `MASTER.md` §Sidebar / §Menus). Mockup v5 screens 1, 6, 7 in the main checkout.

**Prerequisite:** part 2 (`docs/specs/chat/plan.md`) merged into `main`. Work on branch `feat/history` from fresh `origin/main` in `.worktrees/history/`.

## Global Constraints

- Everything in parts 1–2 Global Constraints still holds.
- List: default 20, max 100 (NFR-PERF-01); order `lastMessageAt desc, id desc`; cursor = base64url of `{ lastMessageAt (ISO ms), id }`.
- Title on rename: trim + collapse whitespace, 1–100 chars; rename never changes `lastMessageAt`.
- Not owned or absent → 404 `NOT_FOUND` on every endpoint (never 403).
- Day groups computed in the browser's time zone: "Hôm nay" · "7 ngày trước" · "Cũ hơn".
- Row menu: shadcn `DropdownMenu` `side="bottom" align="start"`, collision-aware, portalled; items icon + text, 44px; delete item red (icon + text); ⋯ always visible under `(hover: none)`.

## Review Focus

1. **Rename to only spaces / 101 chars / emoji-heavy title** → spaces: cancelled with no request; 101: 400 `TITLE_TOO_LONG` and old name restored; length counted in graphemes (`Intl.Segmenter`) on both sides via one shared `titleLength()` in `shared/src/chat.ts`, so a 100-emoji title is accepted. Tests in Tasks 1 and 3.
2. **Delete the conversation that is open and still streaming** → `stop()` first, then delete, then `/`; no late error toast. Test in Task 3.
3. **Log out, log in as another user on the same browser** → no trace of the first user's list. Test in Task 2.
4. **New conversation created between page 1 and page 2** → page 2 has no duplicate and no gap. Test in Task 1.
5. **Menu opened on the last row near the bottom of a short screen / in the 300px mobile drawer** → stays fully visible (flips). Checked in Task 4 at 375 and 768.

---

### Task 1: Server — list, rename, delete

**Files:**
- Modify: `server/src/conversations/conversations.service.ts`, `server/src/conversations/conversations.controller.ts`, `shared/src/errors.ts` (+ `TITLE_EMPTY`, `TITLE_TOO_LONG`), `shared/src/chat.ts`
- Create: `server/src/conversations/dto/list-query.dto.ts`, `server/src/conversations/dto/rename.dto.ts`, `server/src/conversations/cursor.ts`
- Test: `server/src/conversations/cursor.spec.ts`, `server/test/conversations-history.e2e-spec.ts`

**Interfaces — Produces:**
```ts
// shared/src/chat.ts
export interface ConversationSummary { id: string; title: string; lastMessageAt: string }
export interface ConversationPage { items: ConversationSummary[]; nextCursor: string | null }
export const TITLE_EDIT_MAX = 100, LIST_DEFAULT = 20, LIST_MAX = 100;
export function normalizeTitle(raw: string): string; // trim + collapse whitespace
export function titleLength(title: string): number;  // graphemes via Intl.Segmenter
// cursor.ts
export function encodeCursor(c: { lastMessageAt: Date; id: string }): string;
export function decodeCursor(s: string): { lastMessageAt: Date; id: string } | null;
// ConversationsService
list(userId: string, opts: { cursor?: string; limit: number }): Promise<ConversationPage>;  // fetch limit+1 to know nextCursor
rename(userId: string, id: string, title: string): Promise<ConversationSummary | null>;
remove(userId: string, id: string): Promise<boolean>;
```
`GET /api/conversations?cursor&limit` · `PATCH /api/conversations/:id {title}` → `{conversation}` · `DELETE /api/conversations/:id` → 204.
- [ ] **Step 1: Failing tests** — cursor round-trips; garbage → `null`. e2e: 25 conversations (distinct `lastMessageAt`) → page 1: 20 + cursor, page 2: 5 + `null`, union = all 25, no duplicates; **insert a new conversation after page 1, fetch page 2 with the old cursor → still exactly the remaining 5** (Review Focus 4); two conversations with identical `lastMessageAt` split across a page boundary → both appear once; `limit=0`/`101`/`abc` and `cursor=%%%` → 400 `VALIDATION_FAILED`; B's list excludes A's; B `PATCH`/`DELETE` A's → 404 and A's row unchanged; `PATCH` `'   '` → 400 `fields.title=TITLE_EMPTY`; 101 chars → `TITLE_TOO_LONG`; `PATCH` keeps `lastMessageAt` and list order; `DELETE` → 204, its messages gone, second `DELETE` → 404.
- [ ] **Step 2:** FAIL → **Step 3:** implement (row-value comparison `(lastMessageAt, id) < ($1, $2)` via Prisma `OR` clause or `$queryRaw` with parameters) → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(history): list, rename and delete conversations` (body: FR-08, FR-09, FR-10, NFR-PERF-01, invariant #9).

---

### Task 2: Client — query provider, list, groups, wiring to ChatView

**Files:**
- Create: `client/components/app/query-provider.tsx`, `client/lib/conversations.ts`, `client/lib/day-groups.ts`, `client/components/app/conversation-list.tsx`, `client/components/app/conversation-row.tsx`
- Modify: `client/components/app/app-shell.tsx` (wrap in provider; list replaces the "Chưa có cuộc chat nào" placeholder), `client/components/app/sidebar.tsx`, `client/components/chat/chat-view.tsx` callers in `app/(app)/page.tsx` and `app/(app)/c/[id]/page.tsx` (pass seams), `client/components/app/logout-button.tsx` (`queryClient.clear()` before navigating)
- Test: `client/lib/day-groups.test.ts`, `client/lib/conversations.test.ts`, `client/components/app/conversation-list.test.tsx`, extend `client/components/app/app-shell.test.tsx`

**Interfaces — Produces:**
```ts
export const conversationsKey = ['conversations'] as const;
export function useConversations(): UseInfiniteQueryResult<InfiniteData<ConversationPage>>;
export function bumpConversation(qc: QueryClient, e: { id: string; title: string; isNew: boolean }, now?: Date): void; // insert or move to top
export function removeConversation(qc: QueryClient, id: string): void;
export function renameInCache(qc: QueryClient, id: string, title: string): void;
export type DayGroup = 'today' | 'last7' | 'older';
export function groupByDay(items: ConversationSummary[], now: Date): { group: DayGroup; items: ConversationSummary[] }[]; // local time zone, empty groups omitted
```
- [ ] **Step 1: Failing tests** — `groupByDay` with `TZ=Asia/Ho_Chi_Minh`: now 00:01 on the 22nd, item at 23:30 on the 21st → `last7`; now 23:59 on the 21st, same item → `today`; item 8 days old → `older`. `bumpConversation` new → first row of page 1; existing on page 2 → moved to top of page 1, removed from page 2. List: skeleton (3 rows) while loading; "Không tải được lịch sử" + "Thử lại" on error; "Chưa có cuộc chat nào" when empty; last row visible → `fetchNextPage` (mock `IntersectionObserver`); row for the current `/c/<id>` has `aria-current="page"`; "Cuộc chat mới" selected on `/`; clicking a row in the drawer closes the drawer. **Logout → `queryClient.clear()` called before `replace('/login')`** (Review Focus 3).
- [ ] **Step 2:** FAIL → **Step 3:** implement; `onConversationActivity` → `bumpConversation`; `onStreamEnd` → `invalidateQueries(conversationsKey)` → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(history): conversation list in the sidebar with day groups and paging` (body: FR-08).

---

### Task 3: Client — row menu, inline rename, delete dialog

**Files:**
- Create: `client/components/app/conversation-menu.tsx`, `client/components/app/rename-input.tsx`, `client/components/app/delete-conversation-dialog.tsx`, `client/components/ui/{dropdown-menu,alert-dialog,sonner}.tsx` (shadcn add)
- Modify: `client/components/app/conversation-row.tsx`, `client/components/chat/chat-view.tsx` (expose `stop` through a registry or context so the dialog can stop the open conversation), `client/lib/use-conversation-title.ts` (called on rename)
- Test: `client/components/app/conversation-menu.test.tsx`, `client/components/app/rename-input.test.tsx`, `client/components/app/delete-conversation-dialog.test.tsx`

**Interfaces:** `ConversationMenu({ onRename(), onDelete() })` · `RenameInput({ initial, onSubmit(title), onCancel() })` · `DeleteConversationDialog({ conversation, open, onOpenChange })`.
- [ ] **Step 1: Failing tests**
  - Menu: two `menuitem`s "Đổi tên" (pencil) and "Xoá cuộc chat" (trash), delete item has the destructive class on both icon and text; separator between them; trigger `aria-label` "Tuỳ chọn cuộc chat".
  - Rename: input pre-selected; Enter → `PATCH` with normalized title, cache + `useConversationTitle` updated optimistically; Esc → no request; blur → saves; **`'   '` → cancel, no request; server 400 `TITLE_TOO_LONG` → old title restored + toast with the `vi.json` message** (Review Focus 1); `maxLength` 100 on the input.
  - Delete: dialog copy "Xoá cuộc chat này?" / "“<tên>” và toàn bộ tin nhắn trong đó sẽ bị xoá. Không khôi phục được."; "Huỷ" focused by default; confirm → `DELETE` → removed from cache; deleting the open conversation → `replace('/')`; **open conversation streaming → `stop()` called before `DELETE`, no error toast afterwards** (Review Focus 2); 404 from `DELETE` → treated as success (already gone).
- [ ] **Step 2:** FAIL → **Step 3:** implement per `MASTER.md` §Menus and design §5.2 visual details → **Step 4:** PASS; `pnpm -r test lint type-check` clean.
- [ ] **Step 5:** Commit `feat(history): rename in place and delete with confirmation` (body: FR-09, FR-10).

---

### Task 4: Look at the running app, docs, finish

- [ ] **Step 1:** Seed ~30 conversations (real chat or a dev-only script under `server/scripts/`, never shipped in the API). Playwright MCP at 375 / 768 / 1024 / 1440: list with groups, scroll-to-load, open one, rename (Enter, Esc, blur), delete current and non-current, menu position on the first row and **the last visible row** (desktop & tablet: below, opening right past the sidebar edge over the chat; phone drawer: below, opening left), keyboard (Tab to ⋯, Enter, arrows, Esc returns focus). Second browser context with the same account → same list. Log out → log in as another account → empty list. Compare with mockup screens 1, 6, 7.
- [ ] **Step 2:** Fix divergences; on-purpose ones → say so in the conversation + update the companion screen; decisions → ADR.
- [ ] **Step 3:** Docs: `scope.md` FR-08, FR-09, FR-10 → `xong`; README `## Features` bullet "Conversation history per account: grouped by day, loads as you scroll, rename in place, delete with confirmation."; `backlog.md` §Đang làm → empty or the next item; `docs/README.md` status rows by hand; `overview.md` untouched unless scope changed.
- [ ] **Step 4:** Commit `docs: history scope status and features`.
- [ ] **Step 5:** Whole branch: `superpowers:requesting-code-review` → `superpowers:verification-before-completion` (all suites, lint, type-check, build for `shared`, `server`, `client`) → `superpowers:finishing-a-development-branch` → PR `feat/history` → `main` (body: FR-08…10 and the open tech-debt rows), merge.
