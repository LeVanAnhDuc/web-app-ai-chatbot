# Wave 2 · E · Compare two models Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one implementer per group, in its own worktree; an independent reviewer checks the whole branch). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask one question to two models side by side and continue with the answer the user picks.

**Architecture:** `POST /chat/compare` runs two model calls under the conversation lock and multiplexes them into one labelled SSE stream. Both answers are stored with a shared `compareId`; only the picked one counts afterwards. The client keeps the running pair outside `useChat` and hands the picked answer over.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 18, AI SDK 7, Next.js 16, React 19, Tailwind 4, TanStack Query 5, radix-ui, next-intl, vitest.

**Spec:** `docs/specs/wave-2/design.md` (sections marked E, plus §2, §3, §4, §5, §8, §9). Read `docs/03-design/invariants.md` and `docs/design-system/ai-chatbot/MASTER.md` first. Approved mockup: `.superpowers/brainstorm/1701-1798035083/content/wave2-v6.html` in the main checkout.

## Global Constraints

- Branch `feat/compare`, worktree `.worktrees/compare/`, branched from the freshest `origin/main`. Never touch `main`, another worktree, or the databases `aichatbot` / `aichatbot_test`.
- Own environment: server `:5450`, client `:3450` (`next dev -p 3450`), databases `aichatbot_w5` and `aichatbot_w5_test`. Copy the main checkout's `server/.env`, change `PORT`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_TEST`; client `.env.local` points at `:5450`. Never print or commit env values.
- Migrations only add; a merged migration is never edited.
- `userId` comes from the access token; another user's id answers `404`. Every new endpoint has a cross-user e2e test and a 401 test.
- Every visible string is in `client/messages/vi.json`, Vietnamese, sentence case. Colours, type, spacing from `MASTER.md`; Lucide icons; touch targets at least 44px; visible focus; `prefers-reduced-motion` respected.
- Never log message, instruction or skill text (NFR-SEC-02). Provider models are always mocked in tests.
- Before using a library API not already used in this repo, check its current docs or its installed types.
- TDD: failing test, see it fail, implement, see it pass, commit. Conventional Commits, English subject; the body explains why. Do not bypass husky.

## Review Focus

- The user stops while one side is finished and the other is not: both are kept, the finished one can be picked. (Tasks 2, 4)
- A waiting pair is open in two tabs and each picks a different side: the first wins, the second tab shows the stored choice. (Tasks 3, 4)
- The connection drops after both answers were stored but before `done`: a reload shows the pair waiting, a retry does not ask twice. (Tasks 2, 4)
- One model becomes unavailable while compare mode is on: the user sees why and can send normally. (Task 4)
- A very long answer beside a short one, on a phone: both can be read and picked without losing the place. (Task 4)

---

### Task 1: Storage and what counts as history

**Files:** Modify `server/prisma/schema.prisma`, `server/src/conversations/conversations.service.ts`, `server/src/chat/context.ts`, `server/src/search/search.service.ts`, `shared/src/chat.ts`. Create migration `add_compare`, `server/test/compare-storage.e2e-spec.ts`.

**Interfaces — Produces:** assistant metadata gains `compare?: { id: string; picked: boolean | null }` · `savePair(conversationId, compareId, pair: [StoredAssistant, StoredAssistant])` · `pendingCompare(conversationId): Promise<string | null>` · `isPickable(m: { status; text }): boolean` (text present and status `complete` or `stopped`).

- [ ] **Step 1: Failing tests** — an unpicked or waiting answer is never in the AI context, in search or in `lastMessage`; `searchText` is written when an answer is picked and the other side stays empty; message pages and `around` never split a pair, even when the page boundary falls inside it; regenerate on a picked answer replaces the whole pair by one normal answer; editing an earlier message removes the pair, and a pair the client did not list in `removes` → 409.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS → **Step 5:** Commit `feat(compare): store answer pairs`.

### Task 2: `POST /chat/compare`

**Files:** Create `server/src/chat/{compare.service,compare-request.dto,answer-stream}.ts`, `server/test/chat-compare.e2e-spec.ts`. Modify `server/src/chat/{chat.service,chat.controller,chat.module}.ts` (move what both paths share out of `chat.service.ts`: saving the user turn, prompt, timeouts, status of an ended answer), `shared/src/chat.ts`.

**Interfaces — Produces (shared):**
```ts
export type CompareEvent =
  | { type: 'start'; compareId: string; sides: [{ messageId: string; modelId: string }, { messageId: string; modelId: string }] }
  | { type: 'delta'; side: 0 | 1; text: string }
  | { type: 'end'; side: 0 | 1; status: 'complete' | 'stopped' | 'error'; errorCode?: ErrorCode }
  | { type: 'done' };
```
Body: as `POST /chat` submit, with `modelIds: [string, string]` instead of `modelId`.

- [ ] **Step 1: Failing tests** — event order, both answers stored before `done`; both models get the same context and system prompt (account, project, skill); same id twice or an unknown model → 400, nothing stored; one side errors → the other completes, both stored; both error → only the user message is stored, and the same message id with the same models is answered on retry; one side times out before its first text while the other streams; client disconnect stops both and keeps the partial texts; lock: 409 `CHAT_BUSY` while running, free after; waiting pair → `POST /chat`, regenerate and compare answer 409 `COMPARE_PENDING`, while `replaceFrom` works; `isNew` creates the conversation; 401; other user → 404; no message text in the logs.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS, all existing chat suites unchanged → **Step 5:** Commit `feat(compare): answer with two models in one stream`.

### Task 3: Pick

**Files:** Modify `server/src/conversations/{conversations.controller,conversations.service}.ts`, `shared/src/errors.ts`. Test `server/test/compare-pick.e2e-spec.ts`.

- [ ] **Step 1: Failing tests** — `POST /conversations/:id/compare/:compareId/pick { messageId }` → 200 and the next turn's context holds only that answer; same pick again → 200; the other side afterwards → 409; error side, empty side, a message outside the pair → 400; two different picks in parallel → exactly one wins; unknown pair or other user → 404; 401.
- [ ] **Step 2:** FAIL → **Step 3:** implement as one conditional update inside the conversation lock → **Step 4:** PASS → **Step 5:** Commit `feat(compare): pick an answer`.

### Task 4: Compare in the client

**Files:** Create `client/lib/{compare-stream,use-compare}.ts`, `client/components/chat/{compare-pair,compare-pickers}.tsx`, tests. Modify `client/components/chat/{chat-view,composer,message-list}.tsx`, `client/messages/vi.json`.

**Interfaces — Consumes:** `ComposerProps.menuItems` and `belowSlot` (group C), `setMessages` of `useChat`, older pages (group B). **Produces:** `readCompareStream(res: Response, onEvent: (e: CompareEvent) => void): Promise<void>` (tolerates events split over chunks) · `useCompare({ conversationId, onPicked })`.

- [ ] **Step 1: Failing tests** — "So sánh 2 model" in the plus menu turns the mode on: two pickers and ✕ below the box, never the same model twice; with one usable model the item is disabled and says why; both columns fill as events arrive, each with rail, model name and copy; "Chọn câu này" is enabled only when both have ended; an errored side shows its error instead; the composer is locked with "Chọn một câu trả lời để chat tiếp"; stop ends both; picking collapses the other into "Xem câu của <model>", turns compare off and makes the picked model current; failed pick → toast, still pickable; 409 → the stored conversation is loaded; reload while waiting shows the pair; both errored or the request lost → "Thử lại" with the same message id and both models; a conversation whose last message has no answer shows "Chưa có câu trả lời" and "Thử lại"; regenerate is hidden while waiting; a skill chip and a project work in compare; an edit always asks one model; screen readers hear when both answers are ready.
- [ ] **Step 2:** FAIL → **Step 3:** implement: columns from 700px, stacked below; the pair may be 960px wide → **Step 4:** PASS → **Step 5:** Commit `feat(compare): compare two answers side by side`.

### Task 5: Join with group D

Only after D is merged and `origin/main` is merged into this branch.

- [ ] **Step 1: Failing tests** — compare as the first message on a project page binds the conversation to the project and sends its instructions; picking there does not change the global model choice. **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS → **Step 5:** Commit `feat(compare): compare inside a project`.

### Task 6: Look, document, verify

- [ ] **Step 1:** Run server and client on this group's ports. With Playwright MCP at 375 / 768 / 1024 / 1440 check: a live comparison with both models, one side failing, stop, picking either side, the collapsed answer, reload while waiting, long against short answers on the phone. Compare with the mockup; fix divergences or list them in the PR body.
- [ ] **Step 2:** Docs in the same branch: `scope.md` FR-20 → `xong`, `journeys.md` US-05, `glossary.md`, `architecture.md` main flow, `invariants.md` (an unpicked answer never reaches context, search or "last message"), `backlog.md`, `MASTER.md`, README `## Features`. Add `docs/decisions/0010-compare-one-stream-two-answers.md` from `_template.md` and its row in `docs/decisions/README.md`; sync changed headers into `docs/README.md`. Deliberate shortcuts go to `backlog.md` §Nợ kỹ thuật.
- [ ] **Step 3:** `pnpm test && pnpm --filter @ai-chatbot/server test:e2e && pnpm lint && pnpm type-check && pnpm build`. Expected: all pass, no e2e suite skipped.
- [ ] **Step 4:** Commit `docs: wave 2 group E scope, decision and features`.
