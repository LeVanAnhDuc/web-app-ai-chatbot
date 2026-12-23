# Wave 2 · B · Messages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one implementer per group, in its own worktree; an independent reviewer checks the whole branch). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Open long conversations fast, load older messages on scroll, jump to a searched message, and edit a sent message.

**Architecture:** The server pages messages by `seq` and reads the AI context with a separate query. The client keeps older pages outside `useChat` and renders `[...older, ...live]`. Editing is a submit that names the message it replaces.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 18, AI SDK 7, Next.js 16, React 19, Tailwind 4, TanStack Query 5, radix-ui, next-intl, vitest.

**Spec:** `docs/specs/wave-2/design.md` (sections marked B, plus §2, §3, §4, §8, §9). Read `docs/03-design/invariants.md` and `docs/design-system/ai-chatbot/MASTER.md` first. Approved mockup: `.superpowers/brainstorm/1701-1798035083/content/wave2-v6.html` in the main checkout.

## Global Constraints

- Branch `feat/messages`, worktree `.worktrees/messages/`, branched from the freshest `origin/main`. Never touch `main`, another worktree, or the databases `aichatbot` / `aichatbot_test`.
- Own environment: server `:5420`, client `:3420` (`next dev -p 3420`), databases `aichatbot_w2` and `aichatbot_w2_test`. Copy the main checkout's `server/.env`, change `PORT`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_TEST`; client `.env.local` points at `:5420`. Never print or commit env values.
- Migrations only add; a merged migration is never edited.
- `userId` comes from the access token; another user's id answers `404`. Every new endpoint has a cross-user e2e test and a 401 test.
- Every visible string is in `client/messages/vi.json`, Vietnamese, sentence case. Colours, type, spacing from `MASTER.md`; Lucide icons; touch targets at least 44px; visible focus; `prefers-reduced-motion` respected.
- Never log message, instruction or skill text (NFR-SEC-02). Provider models are always mocked in tests.
- Before using a library API not already used in this repo, check its current docs or its installed types.
- TDD: failing test, see it fail, implement, see it pass, commit. Conventional Commits, English subject; the body explains why. Do not bypass husky.

## Review Focus

- Scrolling up while an answer is streaming: older messages load, the stream continues, the view does not jump. (Task 3)
- Editing a message that lives in an older page: everything after it disappears, in both lists. (Task 4)
- Network lost right after "Gửi lại": retry sends the same new message once, nothing is duplicated. (Tasks 2, 4)
- Opening the same search result twice in a row: it scrolls and highlights both times. (Task 5)
- A conversation shorter than one screen: no loader flicker and no endless requests. (Task 3)

---

### Task 1: Message pages on the server

**Files:** Modify `server/src/conversations/{conversations.service,conversations.controller}.ts`, `server/src/chat/chat.service.ts`, `shared/src/chat.ts`. Create `server/src/conversations/message-cursor.ts` (+ spec), `server/src/conversations/dto/messages-query.dto.ts`, `server/test/messages-paging.e2e-spec.ts`. Update `server/test/conversations-read.e2e-spec.ts`.

**Interfaces — Produces:** shared `MESSAGES_PAGE = 30`, `MESSAGES_PAGE_MAX = 100`, `AROUND_BEFORE = 10` · `GET /conversations/:id[?around=]` → `{ conversation, messages, olderCursor: string | null, aroundFound?: boolean }` · `GET /conversations/:id/messages?cursor=&limit=` → `{ messages, olderCursor }` · service `loadPage(userId, id, opts)`, `loadAround(userId, id, messageId)`, `loadContext(conversationId)` (chat-internal, newest 500, used by `ChatService`).

- [ ] **Step 1: Failing tests** — 65 messages → 30 / 30 / 5, oldest first in each page, no gap or duplicate, last `olderCursor` null; exactly 30 → null at once; a new message between pages shifts nothing; `around` a middle message → from 10 before it to the newest, `aroundFound: true`; first message; unknown id or more than 500 back → newest page, `aroundFound: false`; cursor from another conversation, malformed cursor, `limit=101` → 400; other user → 404; 401; the AI context of a 65-message conversation still contains messages older than the first page.
- [ ] **Step 2:** `pnpm --filter @ai-chatbot/server test:e2e messages-paging conversations-read` → FAIL. **Step 3:** Implement; `seq` leaves the service only inside the opaque cursor. **Step 4:** PASS. **Step 5:** Commit `feat(chat): page conversation messages`.

### Task 2: `replaceFrom` on the server

**Files:** Modify `shared/src/chat.ts` (`ChatRequestBody.replaceFrom?: string`), `server/src/chat/{chat-request.dto,chat.service}.ts`, `server/src/conversations/conversations.service.ts`. Test: `server/test/chat-edit.e2e-spec.ts`.

**Interfaces — Produces:** `replaceFromMessage(conversationId, targetId, msg: { id: string; text: string }): Promise<'replaced' | 'missing'>` — one transaction: delete the target and every later `seq`, insert the new user message, touch.

- [ ] **Step 1: Failing tests** — editing message 3 of 6 leaves 1, 2, the new message and its answer; the model receives no deleted text; title unchanged; first message editable; target is an assistant message → 400, nothing deleted; busy conversation → 409, nothing deleted; unknown model → 400, nothing deleted; same new id sent again with the target gone and no answer yet → answered once, one row; already answered → `CHAT_DUPLICATE`; neither id exists → 404; provider error → new message kept, old ones stay deleted; other user → 404; `replaceFrom` with `isNew` or regenerate → 400.
- [ ] **Step 2:** FAIL → **Step 3:** implement inside the conversation lock → **Step 4:** PASS → **Step 5:** Commit `feat(chat): replace a sent message and everything after it`.

### Task 3: Older messages in the client

**Files:** Create `client/lib/older-messages.ts` (+ test). Modify `client/lib/{server-api,use-stick-to-bottom}.ts`, `client/components/chat/{chat-view,message-list}.tsx`, `client/app/(app)/c/[id]/page.tsx`, `client/messages/vi.json`, their tests.

**Interfaces — Produces:** `useOlderMessages(id, initialCursor)` → `{ older: ChatMessage[], hasMore, status: 'idle' | 'loading' | 'error', loadMore(), retry(), truncateFrom(messageId), reset(cursor), showAround(page) }` · `ChatViewProps.initialOlderCursor: string | null`.

- [ ] **Step 1: Failing tests** — near the top → one request, spinner "Đang tải tin cũ hơn…"; pages are prepended in order without duplicates; the first visible message keeps its on-screen offset; error → "Không tải được tin cũ hơn" + "Thử lại", no automatic retry; no more pages → no request; works while `status === 'streaming'`; reloading after `CHAT_DUPLICATE` resets older pages.
- [ ] **Step 2:** FAIL → **Step 3:** implement: `IntersectionObserver` with a 400px top margin; restore the offset in a layout effect from the anchor element's position, with `overflow-anchor: none` so the browser does not correct twice → **Step 4:** PASS → **Step 5:** Commit `feat(chat): load older messages on scroll`.

### Task 4: Edit in the client

**Files:** Create `client/components/chat/edit-message.tsx` (+ test). Modify `client/components/chat/{user-message,message-list,chat-view}.tsx`, `client/lib/chat-transport.ts`, `client/messages/vi.json`, tests.

**Interfaces — Produces:** `<EditMessage initial laterCount onCancel onSubmit(text) />` · `createChatTransport({ …, getReplaceFrom(): string | null })`; the value is kept until the server accepts the request.

- [ ] **Step 1: Failing tests** — copy and edit buttons under a user message, always visible with `(hover: none)`, edit disabled while answering; the box is prefilled and focused with the caret at the end; "2 tin phía sau sẽ bị xoá và hỏi lại." counts both lists, absent when 0; later messages are dimmed; Esc and "Huỷ" restore focus to the edit button; Enter sends, Shift+Enter breaks the line, IME Enter does neither; empty or over 20 000 characters → "Gửi lại" disabled with the reason; sending removes the later messages and posts `replaceFrom` with a new message id; a failed request then "Thử lại" posts the same id and `replaceFrom`; a 409 or 400 puts the old messages back.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS → **Step 5:** Commit `feat(chat): edit a sent message and ask again`.

### Task 5: Jump to a message

**Files:** Create `client/lib/use-jump-to-message.ts` (+ test). Modify `client/components/chat/{chat-view,message-list,user-message,assistant-message}.tsx` (`data-message-id`, focusable target), `client/app/globals.css`, `client/messages/vi.json`.

- [ ] **Step 1: Failing tests** — `?m=` of a loaded message scrolls to it, focuses it, outlines it for 2s and removes `m` with `history.replaceState`; not loaded → one `?around=` request, then the same; `aroundFound: false` → toast "Không mở được đúng tin này" and the view stays at the end; the same `m` again works again; the view is not pulled back to the bottom afterwards; reduced motion → no smooth scroll.
- [ ] **Step 2:** FAIL → **Step 3:** implement from `useSearchParams`; merge `around` rows that are not in `useChat` through `showAround` → **Step 4:** PASS → **Step 5:** Commit `feat(chat): open a conversation at a message`.

### Task 6: Look, document, verify

- [ ] **Step 1:** Run server and client on this group's ports. With Playwright MCP at 375 / 768 / 1024 / 1440 check: a 120-message conversation scrolled to its start, editing first / middle / last messages, `?m=` links, touch emulation. Compare with the mockup; fix divergences or list them in the PR body.
- [ ] **Step 2:** Docs in the same branch: `scope.md` FR-13, FR-14 → `xong`, `architecture.md` main flow, `backlog.md` (remove the 500-message row, add the `around` exception to NFR-PERF-01), `invariants.md` (older pages never enter `useChat`), `MASTER.md` (message actions, edit box), README `## Features`. Add `docs/decisions/0011-message-pages-outside-usechat.md` from `_template.md` and its row in `docs/decisions/README.md`; sync changed headers into `docs/README.md`. Deliberate shortcuts go to `backlog.md` §Nợ kỹ thuật.
- [ ] **Step 3:** `pnpm test && pnpm --filter @ai-chatbot/server test:e2e && pnpm lint && pnpm type-check && pnpm build`. Expected: all pass, no e2e suite skipped.
- [ ] **Step 4:** Commit `docs: wave 2 group B scope, decision and features`.
