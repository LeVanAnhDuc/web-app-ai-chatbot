# Usage, token quotas and admin page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Users see how many tokens they used and are stopped at a daily per-model quota; admins set quotas, manage roles and see what is left on each provider key.

**Architecture:** A `usage` module owns the daily counters, limits and the quota check; `chat` calls it before a turn and after every model call. An `admin` module composes `usage`, `users` and the provider adapters behind `AdminGuard`. The client adds a Settings tab, `/admin` pages and quota states in the chat.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL, AI SDK 7, Next.js 16, React 19, Tailwind 4, TanStack Query 5, radix-ui, next-intl, vitest. No new dependency.

**Spec:** `docs/specs/usage/design.md`, ADR-0012, ADR-0013, ADR-0014. Read `docs/03-design/invariants.md` and `docs/design-system/ai-chatbot/MASTER.md` first. Approved mockup: `.superpowers/brainstorm/1746-1798079113/content/usage-layout-v6.html` in the main checkout.

## Global Constraints

- Branch `feat/usage`, worktree `.worktrees/usage/`. Never touch `main` or the main checkout's uncommitted health files.
- Own environment: server `:5460`, client `:3460`, databases `aichatbot_usage` and `aichatbot_usage_test`. Copy the main checkout's `server/.env`, change `PORT`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_TEST`; client `.env.local` points at `:5460`. Never print or commit env values.
- One migration, `add_usage`, only adding. Day columns are written from a `YYYY-MM-DD` string computed in code; no SQL `now()`.
- `userId` comes from the access token. Every `/admin/*` route has a 401 test and a non-admin 404 test.
- Limits are integers from 0 to 1 000 000 000. Page size is 25, 50 or 100; default 25.
- Never log message text, keys, provider bodies or emails (NFR-SEC-02). No test reaches a real provider.
- Every visible string is in `client/messages/vi.json`, sentence case. Colours, type and spacing from `MASTER.md`; touch targets at least 44px; visible focus.
- Numbers with `Intl.NumberFormat('vi-VN')`; times in the browser's time zone.
- `shared` is built once before server/client commands. TDD; Conventional Commits; do not bypass husky.

## Review Focus

- Stop pressed just before an answer ends, over and over: every one is charged. (Task 2)
- Out of quota while editing an old message: nothing deleted, the typed text is still in the edit box. (Tasks 3, 8)
- A page left open across 00:00 UTC: the picker and the usage tab stop saying "used up" without a reload. (Task 7)
- Searching a user by text holding `%` or `_`: plain characters, not wildcards. (Task 6)
- Two admins removing each other at the same moment: one admin is left. (Task 6)

---

## Order and parallel work

| Wave | Tasks | Where |
| --- | --- | --- |
| 1 | 1 | `feat/usage` |
| 2 | 2 → 3 → 4 (server) · 7 (client) | server in `feat/usage`, client in its own worktree |
| 3 | 5 · 6 · 8 · 9 | one worktree each |
| 4 | 10 | `feat/usage` |
| 5 | 11, with one independent review of the whole branch | `feat/usage` |

Tasks that run at the same time get their own worktree, branch and test database (`aichatbot_usage_t<N>_test`), and are merged into `feat/usage` in task order. `client/messages/vi.json` and `app.module.ts` are shared: add keys or lines, never reorder.

### Task 1: Schema, shared types, role

**Files:** Modify `server/prisma/schema.prisma`, `shared/src/{user,errors,index}.ts`, `server/src/users/users.service.ts`, `server/package.json`, `server/test/utils/db.ts`. Create migration `add_usage`, `shared/src/usage.ts`, `server/scripts/grant-admin.mjs`. Tests: `server/test/auth.e2e-spec.ts`.

**Produces (shared):**

```ts
type UserRole = 'user' | 'admin';                     // PublicUser gains role: UserRole
const LIMIT_TOKENS_MAX = 1_000_000_000;
const USAGE_DAYS = 30;
const USER_PAGE_SIZES = [25, 50, 100] as const;
interface ModelUsage { modelId: string; label: string; provider: ProviderId | null; used: number; limit: number | null; turns: number }
interface UsageToday { resetsAt: string; models: ModelUsage[] }
interface UsageDay { day: string; models: { modelId: string; tokens: number; turns: number }[] }
interface UsageHistory { days: UsageDay[]; models: { modelId: string; label: string; provider: ProviderId | null }[] }
interface QuotaMetric { kind: 'requests' | 'tokens'; window: 'day' | 'minute'; modelId?: string; modelLabel?: string; used: number; limit: number | null; source: 'provider' | 'counted'; observedAt: string; resetsAt: string | null; editable: boolean }
interface ProviderQuota { provider: ProviderId; status: 'ok' | 'unavailable'; metrics: QuotaMetric[] }
interface ModelLimitRow { modelId: string; label: string; provider: ProviderId; dailyTokens: number | null }
interface AdminUserRow { id: string; email: string; role: UserRole; tokensToday: number }
interface AdminUserPage { items: AdminUserRow[]; total: number }
interface AdminUserDetail { user: PublicUser & { createdAt: string }; today: UsageToday; limits: (ModelLimitRow & { defaultTokens: number | null })[]; history: UsageHistory }
```

New `ERROR_CODES`: `QUOTA_EXCEEDED`, `OWN_ROLE`. New `FIELD_ERROR_CODES`: `LIMIT_INVALID`. `ApiErrorBody` gains `modelIds?: string[]`.

- [ ] **Step 1: Failing tests** — register, login, refresh and `GET /auth/me` return `role: 'user'`; after `UPDATE "User" SET role = 'admin'`, `/auth/me` returns `admin` with the same cookie.
- [ ] **Step 2: Run** `pnpm --filter @ai-chatbot/server test:e2e auth` — FAIL, `role` undefined.
- [ ] **Step 3: Implement** the schema of design §2 (index `UsageDaily(day, modelId)` is not needed: no query reads by day alone) and the types. `resetDb` also truncates `ModelLimit`, `ProviderLimit`, `ProviderUsageDaily`, which do not cascade from `User`.
- [ ] **Step 4:** `grant-admin.mjs <email>`: `pg` + `dotenv`, email normalized as on login, prints whether a row changed, exits 1 when there is no such account. Script `admin:grant`.
- [ ] **Step 5: Run** the auth e2e and `pnpm type-check` — PASS. Grant a dev account and see `role = admin`.
- [ ] **Step 6: Commit** `feat(usage): add usage, limit and role tables`

### Task 2: Count every model call

**Files:** Create `server/src/usage/{usage.module,usage.service,days,estimate}.ts`, `days.spec.ts`, `estimate.spec.ts`, `server/test/usage-count.e2e-spec.ts`. Modify `server/src/chat/{answer-stream,chat.service,compare.service,chat.module}.ts`, `server/src/app.module.ts`.

**Produces:**

```ts
utcDay(now: Date): string;  nextUtcMidnight(now: Date): Date;
pacificDay(now: Date): string;  nextPacificMidnight(now: Date): Date;   // America/Los_Angeles through Intl
estimateTokens(text: string): number;                                   // ceil(code points / 3); '' -> 0
interface CallUsage { inputTokens: number; outputTokens: number; charged: boolean; requested: boolean }
UsageService.record(e: { userId: string; modelId: string; startedAt: Date; usage: CallUsage }): Promise<void>; // never throws
```

`runAnswer` returns `usage: CallUsage` beside `AnswerEnd`. `charged`: goes to the user's counter; `requested`: false only for a 429.

- [ ] **Step 1: Failing unit tests** — `utcDay('2026-12-24T23:59:59.999Z')` = `2026-12-24`; `pacificDay('2026-12-24T07:59:00Z')` = `2026-12-23`, `08:00Z` = `2026-12-24`; in July the border is `07:00Z`; `nextPacificMidnight` is right on both days the clock changes in 2026 (8 March, 1 November); `estimateTokens('abc')` = 1, `'abcd'` = 2, `'👍👍👍'` = 1.
- [ ] **Step 2: Failing e2e tests** — one per row of design §3 on `POST /chat`: reported usage is stored exactly; hang-up after text is charged by the estimate; hang-up before text charges the input; provider 500 without text charges nothing but counts a request; 429 counts nothing; a failure after text is charged. A comparison writes one turn for each model. Two answers at once in two conversations add up. Deleting the conversation keeps the count. A second stopped answer adds to the first.
- [ ] **Step 3: Run** both — FAIL.
- [ ] **Step 4: Implement.** Totals come from the stream's `finish` part (read the installed `TextStreamFinishPart` for the field); a missing or NaN count falls back to the estimate. `record` runs before `finish` / `done` is sent to the client and before the lock is released. The two upserts are raw `INSERT … ON CONFLICT DO UPDATE SET x = t.x + EXCLUDED.x`. `ProviderUsageDaily.day` is the Pacific day for `gemini`, else the UTC day.
- [ ] **Step 5: Run** new tests plus the whole server suite — PASS.
- [ ] **Step 6: Commit** `feat(usage): count tokens of every model call`

### Task 3: Stop at the quota

**Files:** Modify `server/src/usage/usage.service.ts`, `server/src/chat/{chat,compare}.service.ts`, `docs/03-design/invariants.md`. Create `server/test/usage-quota.e2e-spec.ts`.

**Produces:** `UsageService.assertWithinQuota(userId: string, modelIds: string[], now: Date): Promise<void>` throwing `ApiException(429, { code: 'QUOTA_EXCEEDED', modelIds })`; `limitsFor(userId: string): Promise<Map<string, number>>` (own limit over default).

- [ ] **Step 1: Failing tests** — no limit: never refused; used 99 of 100: allowed; 100 of 100: 429 naming the model; limit 0 refuses the first message; own limit above and below the default wins; yesterday's usage does not count; an admin is refused too; the other model still works. Refused on a new conversation: no conversation exists. Refused on `replaceFrom`: every message is still there. Refused on regenerate: the old answer is still there. Compare with one model used up: 429 with only that id, nothing stored, no model called.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**, called right after `resolveModel` and before `runTurn`, with one query for both models. The turn's `startedAt` is the `now` given here.
- [ ] **Step 4: Run** the server suite — PASS.
- [ ] **Step 5:** Add invariants 23 (every model call goes through `record`, also when stopped) and 24 (the quota check runs before any write of the turn).
- [ ] **Step 6: Commit** `feat(usage): refuse a turn when the daily quota is used up`

### Task 4: Usage API

**Files:** Create `server/src/usage/usage.controller.ts`, `server/test/usage-read.e2e-spec.ts`. Modify `usage.service.ts`.

**Produces:** `GET /usage/today` → `UsageToday`; `GET /usage/history` → `UsageHistory`; service methods `today(userId, now)`, `history(userId, now)` for Task 6.

- [ ] **Step 1: Failing tests** — a new user gets every available model with 0 and `limit: null`; `resetsAt` is the next UTC midnight; a used model that left the catalog is listed with its id as label and `provider: null`; history has exactly 30 days, oldest first, today last, empty days with `models: []`; day 31 is left out; another user's usage never shows; 401 on both.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (bigint → number at this edge). **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(usage): expose today's usage and the last 30 days`

### Task 5: Provider quota adapters

**Files:** Create `server/src/quota/{quota.module,provider-quota.adapter,openrouter.adapter,gemini.adapter,provider-quota.service}.ts` and one spec per adapter. Modify `server/src/ai/model-catalog.service.ts` only if it cannot already say which providers are usable.

**Produces:**

```ts
abstract class ProviderQuotaAdapter {
  abstract readonly provider: ProviderId;
  abstract read(now: Date): Promise<QuotaMetric[]>;            // throws = unavailable
}
ProviderQuotaService.readAll(now: Date): Promise<ProviderQuota[]>;  // providers of ModelCatalog.available() that have an adapter
```

- [ ] **Step 1: Failing unit tests**, `fetch` injected. OpenRouter: maps `free_model_daily_requests {used, limit, remaining}`; field missing, 401, malformed JSON or 5s timeout → throws an error without key or body; two reads in 30s make one request; after a failure the next read tries again. Gemini: counts of the Pacific day per model against `ProviderLimit`, `source: 'counted'`, `editable: true`, `limit: null` when unset. Service: one adapter throwing leaves the other cards `ok`; no key → no card; `GROQ_API_KEY` set but no Groq model → no card.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS. **Step 5:** With the dev key, call the OpenRouter adapter once and compare the shape with the test fixture; print field names only.
- [ ] **Step 6: Commit** `feat(quota): read provider quotas through adapters`

### Task 6: Admin API

**Files:** Create `server/src/admin/{admin.module,admin.guard,admin.controller,admin-users.service}.ts`, `dto/*.ts`, `server/test/{admin-limits,admin-users}.e2e-spec.ts`. Modify `usage.service.ts` (limit writes), `users.service.ts`, `app.module.ts`.

**Produces:** the `/admin/*` routes of design §5. Bodies: `PUT /admin/limits` and `PUT /admin/users/:id/limits` take `{ limits: { modelId: string; dailyTokens: number | null }[] }` (null removes; models not named stay); `PUT /admin/provider-limits/:modelId` takes `{ requestsPerDay: number | null; tokensPerDay: number | null }`; `PUT …/role` takes `{ role: UserRole }`. `GET /admin/limits` → `{ limits: ModelLimitRow[]; customAccounts: number }`.

- [ ] **Step 1: Failing tests** — each route: 401 without cookie, 404 for a user, works for an admin, 404 at once after the role is taken away with the same cookie. Limits: -1, 1.5, `'5'`, 1 000 000 001 → 400 `LIMIT_INVALID`; unknown model → 400 `MODEL_UNAVAILABLE`; a saved limit applies to the next message. Users: ordered by email; pages of 25 with 30 accounts; `size=10` → 400; page past the end → `items: []` with the true `total`; `q` ignores case; `q=%` and `q=_` match only those characters; `tokensToday` right for a page with one query. Role: own → 409 `OWN_ROLE`; unknown id or not a uuid → 404; two admins demoting each other in parallel → one 200, one 404, one admin left.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** The role change selects all admin rows `FOR UPDATE` ordered by id, then checks the caller is still among them.
- [ ] **Step 4: Run** the server suite and lint — PASS.
- [ ] **Step 5: Commit** `feat(admin): manage limits, accounts and roles`

### Task 7: Usage tab

**Files:** Create `client/lib/usage.ts`, `client/components/usage/{usage-bars,usage-chart,usage-view}.tsx` with tests. Modify `client/components/settings/settings-view.tsx`, `client/messages/vi.json`, `client/lib/format-count.ts` if it fits.

**Produces:** `usageTodayKey`, `useUsageToday()`, `useUsageHistory()`, `leftOf(m: ModelUsage): number | null`, `<UsageBars today />`, `<UsageChart history />`.

- [ ] **Step 1: Failing tests** — `?tab=usage` selects the tab and the other two still work; bar shows `31.000 / 50.000 token · 18 lượt` and `Còn 19.000 token`; at the limit `Đã hết hôm nay`; no limit: no bar, `Không giới hạn`; load failure shows retry; chart: 30 columns, arrow keys and pointer pick a day and its numbers show, hidden table has 30 rows, no usage at all shows an empty-state sentence; `useUsageToday` fetches again when `resetsAt` passes (fake timers).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** to mockup screen 1. **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(usage): show usage in settings`

### Task 8: Quota in the chat

**Files:** Modify `client/components/chat/{error-panel,model-picker,chat-view}.tsx`, `client/lib/{chat-errors,use-compare}.ts`, `client/messages/vi.json` and their tests.

- [ ] **Step 1: Failing tests** — `QUOTA_EXCEEDED` panel names the model and the local reset time, has "Gửi bằng model khác", has no "Thử lại"; picking another model sends the same message with the same id; first message of a new chat refused, then sent with another model: `isNew` is still true; refused edit: messages back, edit box open with the typed text, toast; refused regenerate: old answer back; refused comparison: toast naming the model, question back in the composer with its skill, comparison still on; picker shows `Còn 19.000 token hôm nay` or `Đã hết hôm nay` and the item can still be picked; without limits the picker is as before; usage is fetched again after each answer.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**: the edit's `refused` test gains `QUOTA_EXCEEDED`; `comparisonRefused` handles it like `MODEL_UNAVAILABLE` but leaves the mode on and does not reload models.
- [ ] **Step 4: Run** the client suite — PASS.
- [ ] **Step 5: Commit** `feat(chat): say when a model's daily quota is used up`

### Task 9: Admin pages: providers and limits

**Files:** Create `client/app/(app)/admin/{layout,page}.tsx`, `client/lib/admin.ts`, `client/components/admin/{admin-view,provider-cards,provider-limit-dialog,limits-form}.tsx` with tests. Modify `client/components/app/account-menu.tsx`, `client/messages/vi.json`.

- [ ] **Step 1: Failing tests** — menu item only for `role: 'admin'`; layout calls `notFound()` for a user; a card for each provider the API returns and no other, in both statuses (`ok`, `unavailable`); every metric shows its source and time; "Cập nhật" fetches again; limits form: thousands separators while typing, empty = no limit, `12a` refused in the field, "Huỷ" restores, save sends only changed models, the number of accounts with their own limit is shown.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** to mockup screens 3 and 4. **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(admin): provider quotas and default limits pages`

### Task 10: Admin pages: users

**Files:** Create `client/app/(app)/admin/users/[id]/page.tsx`, `client/components/admin/{users-table,pager,user-view,role-dialog}.tsx` with tests. Modify `client/lib/admin.ts`, `client/messages/vi.json`, `docs/design-system/ai-chatbot/MASTER.md`.

- [ ] **Step 1: Failing tests** — `q`, `page`, `size` read from and written to the URL; typing waits 300ms and goes to page 1; changing size goes to page 1; page past the end goes to the last page; first and last page disable their arrow; role column is only "Admin" or "Người dùng"; no result says so; a row is a link reachable by keyboard; more than 7 pages collapse to `1 … 4 5 6 … 12`; user page: own limits, "Bỏ" returns to the default, role dialog asks first, no role button on the own account, unknown id shows the not-found page.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** to mockup screens 5 and 6: the page fills the pane's height, only the table body scrolls, sticky header, pager on one line (below 700px `‹ 1 / 6 ›`).
- [ ] **Step 4: Run** the client suite, lint, type-check — PASS.
- [ ] **Step 5:** Add "Usage bar", "Usage chart", "Table and pager" to `MASTER.md`.
- [ ] **Step 6: Commit** `feat(admin): accounts table and account page`

### Task 11: See it run, documents, review

- [ ] **Step 1:** `pnpm test`, `pnpm type-check`, `pnpm lint`, server e2e, client `build` — all pass.
- [ ] **Step 2:** Run the app; screenshot all six screens at 375, 768, 1024 and 1440 and compare with the mockup; go through keyboard, focus, submit and error states. One real message per provider: its tokens appear in the usage tab. Set a limit of 1 and see the refusal, then send with the other model.
- [ ] **Step 3:** Update `architecture.md` (modules `usage`, `quota`, `admin`), `glossary.md` (mức dùng, trần, admin), `nfr.md` (PII: usage per account), `scope.md` (FR-21…25 `xong`), `backlog.md` (soft limit under parallel sends; estimated tokens; no admin audit log), `README.md` features, `docs/README.md`, `CLAUDE.md` (`admin:grant`).
- [ ] **Step 4:** superpowers:requesting-code-review on the whole branch; fix what is real; run Step 1 again.
- [ ] **Step 5: Commit**, then superpowers:finishing-a-development-branch.
