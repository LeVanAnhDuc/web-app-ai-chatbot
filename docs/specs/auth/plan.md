# Phần 1 · Khung dự án + đăng nhập — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pnpm monorepo where a user can register, log in, stay logged in (JWT access + refresh in httpOnly cookies) and log out, landing in the approved app shell at 375 / 768 / 1024 / 1440.

**Architecture:** `shared/` (framework-free TS: password rules, email normalisation, error codes) is imported by `server/` (NestJS + Prisma + PostgreSQL, `/api` prefix, `:5400`) and `client/` (Next.js App Router + Tailwind + shadcn/ui + next-intl, `:3400`). The browser calls the API directly with `credentials: 'include'`; refresh runs in the browser only.

**Tech Stack:** pnpm 10 · TypeScript · NestJS · `@nestjs/jwt` · `@nestjs/throttler` · `argon2` · `cookie-parser` · class-validator · Prisma (current major, `prisma-client` generator + `@prisma/adapter-pg`) · Vitest + supertest · Next.js App Router · Tailwind · shadcn/ui · Lucide · next-intl · Vitest + Testing Library · tsup.

**Spec:** `docs/specs/auth/design.md` (+ `docs/design-system/ai-chatbot/MASTER.md`, ADR-0002, ADR-0003, ADR-0004). Approved mockup (not in repo, gitignored): `<main checkout>/.superpowers/brainstorm/1292-1797844174/content/chat-screens-v5.html` — screens 2 (empty shell), 6 (drawer), 8–10 (auth). Worktrees do not contain it; open it from the main checkout.

## Global Constraints

- pnpm 10; `packageManager` pinned in every `package.json`; only `pnpm-lock.yaml` committed. Look up each library's current docs (Context7) when installing — pin what you install.
- Ports: server `5400`, client `3400`. DBs: `aichatbot` (dev), `aichatbot_test` (tests). PostgreSQL local, no Docker.
- API prefix `/api`. Error body always `{ code, fields?, retryAfterSeconds? }` — no stack, table name or SQL (NFR-SEC-06). Server returns codes, never copy.
- No hardcoded UI strings: every visible string in `client/messages/vi.json` (NFR-I18N-01).
- Access JWT: `JWT_ACCESS_SECRET`, HS256, 15 min, payload `{ sub }`, cookie `access_token` `Path=/`. Refresh JWT: `JWT_REFRESH_SECRET`, 30 days sliding, payload `{ sub, typ: "refresh" }`, cookie `refresh_token` `Path=/api/auth`. Both `httpOnly`, `SameSite=Lax`, `Secure` when `NODE_ENV=production`, optional `Domain=COOKIE_DOMAIN`.
- Rate limit: `register`, `login`, `refresh` — 10 req / 60 s / IP (NFR-SEC-03).
- Password: 8–128 chars · ≥1 letter and ≥1 digit · not equal to email (case-insensitive). Email: trim + lowercase, valid format, ≤254.
- Invariants to keep: #1 UTC · #3 controllers never touch Prisma · #8 guard → validate → handler · #11 no `NEXT_PUBLIC_` secret · #12 cookies httpOnly + `credentials: 'include'` · #13 two secrets, no cross-use.
- Visuals only from `MASTER.md` tokens; Be Vietnam Pro + JetBrains Mono; Lucide icons; 44px min touch targets; visible focus; `prefers-reduced-motion` honoured.
- Conventional Commits, English subject, scope `auth` / `shared` / `server` / `client` / `docs`; bodies cite IDs (FR-01, ADR-0004…).

## Review Focus

1. **Login with different casing/spaces** (`"  Anh.Nguyen@Gmail.com "` after registering `anh.nguyen@gmail.com`) → logs in. Test in Task 5.
2. **Huge password** (10 000 chars) → `400 VALIDATION_FAILED` with `PASSWORD_TOO_LONG`, fast, argon2 never runs. Test in Task 5.
3. **Double-click "Tạo tài khoản"** → one request; button disabled while pending. Test in Task 8.
4. **`next` pointing off-site or at an auth page** (`//evil.com`, `https://evil.com`, `/login`) → `/`. Test in Task 6.
5. **User deleted while their refresh cookie is still valid** → refresh `401 AUTH_REFRESH_INVALID`, both cookies cleared. Test in Task 5.

---

### Task 1: Workspace + `shared/` package

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `.npmrc` (if needed for workspace linking), `.husky/pre-commit`, `.lintstagedrc.json`
- Modify: `.gitignore` (add `node_modules/`, `dist/`, `.next/`, `.worktrees/`, `coverage/`, `**/src/generated/`)
- Modify: `.env.example` → becomes a pointer: one line each to `server/.env.example`, `client/.env.example`
- Create: `shared/package.json` (`name: "@ai-chatbot/shared"`, builds ESM + CJS + `.d.ts` with tsup to `dist/`, scripts `build`, `dev` (watch), `test`), `shared/tsconfig.json`
- Create: `shared/src/index.ts`, `shared/src/errors.ts`, `shared/src/email.ts`, `shared/src/password.ts`, `shared/src/user.ts`
- Test: `shared/src/email.test.ts`, `shared/src/password.test.ts`

**Interfaces — Produces:**
```ts
// errors.ts
export const ERROR_CODES = ['VALIDATION_FAILED','AUTH_EMAIL_TAKEN','AUTH_INVALID_CREDENTIALS',
  'AUTH_REFRESH_INVALID','UNAUTHENTICATED','RATE_LIMITED','NOT_FOUND','INTERNAL'] as const;
export type ErrorCode = typeof ERROR_CODES[number];
export const FIELD_ERROR_CODES = ['REQUIRED','EMAIL_INVALID','EMAIL_TOO_LONG','PASSWORD_TOO_SHORT',
  'PASSWORD_TOO_LONG','PASSWORD_NEEDS_LETTER_AND_DIGIT','PASSWORD_SAME_AS_EMAIL'] as const;
export type FieldErrorCode = typeof FIELD_ERROR_CODES[number];
export interface ApiErrorBody { code: ErrorCode; fields?: Partial<Record<'email'|'password', FieldErrorCode>>; retryAfterSeconds?: number }
// email.ts
export const EMAIL_MAX = 254;
export function normalizeEmail(raw: string): string;            // trim + toLowerCase
export function emailError(normalized: string): FieldErrorCode | null; // REQUIRED | EMAIL_TOO_LONG | EMAIL_INVALID | null
// password.ts
export const PASSWORD_MIN = 8, PASSWORD_MAX = 128;
export interface PasswordChecks { minLength: boolean; maxLength: boolean; letterAndDigit: boolean; notEmail: boolean }
export function checkPassword(password: string, email: string): PasswordChecks;
export function passwordError(password: string, email: string): FieldErrorCode | null;
  // order: REQUIRED → PASSWORD_TOO_LONG → PASSWORD_TOO_SHORT → PASSWORD_NEEDS_LETTER_AND_DIGIT → PASSWORD_SAME_AS_EMAIL
// user.ts
export interface PublicUser { id: string; email: string }
```

- [ ] **Step 1:** Create the worktree per `superpowers:using-git-worktrees`: branch `feat/auth` from fresh `origin/main` at `.worktrees/auth/` (each part gets its own branch + PR merged into `main` before the next part starts). Copy the uncommitted docs from the main checkout (`docs/**` changed today) into it and commit them first: `docs: product, scope, architecture and auth design for part 1` (body: US-01…03, FR-01…11, ADR-0001…0004).
- [ ] **Step 2:** Root `package.json` (`private`, `packageManager: "pnpm@10.x"` matching the installed pnpm, scripts `build`: `pnpm -r build`, `test`: `pnpm -r test`, `lint`, `type-check`; devDeps `husky`, `lint-staged`), `pnpm-workspace.yaml` listing `shared`, `server`, `client`. `pnpm install` succeeds.
- [ ] **Step 3: Write failing tests** — `email.test.ts`: `normalizeEmail('  Anh.Nguyen@Gmail.com ') === 'anh.nguyen@gmail.com'`; `emailError('')==='REQUIRED'`; `emailError('a@b')==='EMAIL_INVALID'`; `emailError('x'.repeat(250)+'@a.vn')==='EMAIL_TOO_LONG'`; `emailError('minh.tran@outlook.com')===null`. `password.test.ts` (table-driven, email `minh.tran@outlook.com`): `''→REQUIRED`, `'abc123'→PASSWORD_TOO_SHORT`, `'a1'.repeat(65)` (130)→`PASSWORD_TOO_LONG`, `'abcdefgh'→PASSWORD_NEEDS_LETTER_AND_DIGIT`, `'12345678'→PASSWORD_NEEDS_LETTER_AND_DIGIT`, `'MINH.TRAN@outlook.com1'` vs email `minh.tran@outlook.com1`→`PASSWORD_SAME_AS_EMAIL`, `'matkhau2026'→null`; `checkPassword('matkhau', e)` → `{minLength:false,maxLength:true,letterAndDigit:false,notEmail:true}`; letters include Vietnamese (`'mậtkhẩu2026'→null`).
- [ ] **Step 4:** Run `pnpm --filter @ai-chatbot/shared test` → FAIL (modules missing).
- [ ] **Step 5:** Implement the five files. "Letter" = Unicode letter (`\p{L}`), "digit" = `\p{Nd}`.
- [ ] **Step 6:** Run tests → PASS. `pnpm --filter @ai-chatbot/shared build` emits `dist/index.{js,cjs,d.ts}`.
- [ ] **Step 7:** Commit `chore(shared): pnpm workspace and shared validation package` (body: FR-01, design §5.1, §5.4).

---

### Task 2: Server skeleton — config, Prisma `User`, error shape, health

**Files:**
- Create: `server/` via Nest CLI (strict TS), then: `server/.env.example`, `server/prisma/schema.prisma`, `server/prisma.config.ts` (if the installed Prisma uses it), first migration `init_user`
- Create: `server/src/config/env.ts` (validates env at boot), `server/src/prisma/prisma.module.ts`, `server/src/prisma/prisma.service.ts`, `server/src/common/api-exception.ts`, `server/src/common/api-exception.filter.ts`, `server/src/health/health.controller.ts`, `server/src/main.ts`, `server/src/app.module.ts`
- Test: `server/test/health.e2e-spec.ts`, `server/test/utils/test-app.ts`, `server/test/utils/db.ts`, `server/src/config/env.spec.ts`

**Interfaces — Produces:**
```ts
// env.ts
export interface Env { NODE_ENV: 'development'|'test'|'production'; PORT: number; DATABASE_URL: string;
  CLIENT_ORIGIN: string; JWT_ACCESS_SECRET: string; JWT_REFRESH_SECRET: string; COOKIE_DOMAIN?: string }
export function loadEnv(source: Record<string, string|undefined>): Env; // throws Error listing every missing/invalid key
// secrets: length ≥ 32 and ACCESS !== REFRESH (invariant #13); PORT default 5400
// api-exception.ts
export class ApiException extends HttpException { constructor(status: number, body: ApiErrorBody) }
// api-exception.filter.ts — global; ApiException → its body; class-validator BadRequest → 400 VALIDATION_FAILED with fields;
//   ThrottlerException → 429 RATE_LIMITED + retryAfterSeconds (from the Retry-After header the throttler sets);
//   NotFound → 404 NOT_FOUND; anything else → 500 INTERNAL (log server-side without request body — NFR-SEC-02)
// PrismaService extends generated PrismaClient (adapter-pg, DATABASE_URL), connects on init
// test-app.ts
export async function createTestApp(): Promise<INestApplication>; // same bootstrap as main.ts (applyAppConfig)
export function applyAppConfig(app: INestApplication, env: Env): void; // prefix 'api', cookie-parser, CORS {origin: CLIENT_ORIGIN, credentials: true}, filter, ValidationPipe
// db.ts
export async function resetDb(prisma: PrismaService): Promise<void>; // TRUNCATE "User" CASCADE
```
`User` model: `id String @id @default(uuid()) @db.Uuid` · `email String @unique` · `passwordHash String` · `createdAt DateTime @default(now()) @db.Timestamptz(3)` · `updatedAt DateTime @updatedAt @db.Timestamptz(3)`.

`server/.env.example` lists, each with *đọc bởi / bắt buộc khi / lấy ở đâu* (template style of the old root file): `DATABASE_URL`, `DATABASE_URL_TEST`, `PORT`, `CLIENT_ORIGIN=http://localhost:3400`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (how to generate: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`), `COOKIE_DOMAIN` (optional), `NODE_ENV`.

- [ ] **Step 1: Failing tests** — `env.spec.ts`: missing `JWT_ACCESS_SECRET` → throws mentioning it; secret of 10 chars → throws; equal secrets → throws; valid source → `PORT === 5400` by default. `health.e2e-spec.ts`: `GET /api/health` → `200 {status:'ok'}`; `GET /api/nope` → `404 {code:'NOT_FOUND'}` and body has no `stack`/`message` keys. e2e suite uses `DATABASE_URL_TEST`; if unset, `describe.skip` with a console note.
- [ ] **Step 2:** Run `pnpm --filter server test` and `pnpm --filter server test:e2e` → FAIL.
- [ ] **Step 3:** Implement the files above; `main.ts` = `loadEnv(process.env)` → `applyAppConfig` → listen on `PORT`. e2e setup runs `prisma migrate deploy` against `DATABASE_URL_TEST` once (Vitest `globalSetup`).
- [ ] **Step 4:** Create DBs, `pnpm --filter server exec prisma migrate dev --name init_user`; rerun both suites → PASS. `pnpm --filter server start:dev` answers `curl localhost:5400/api/health`.
- [ ] **Step 5:** Commit `feat(server): NestJS skeleton with env validation, Prisma user model and error shape` (body: NFR-SEC-04, NFR-SEC-06, invariant #13).

---

### Task 3: `users` module — create, find, verify password

**Files:**
- Create: `server/src/users/users.module.ts`, `server/src/users/users.service.ts`, `server/src/users/password-hasher.ts`
- Test: `server/src/users/users.service.int-spec.ts` (needs `DATABASE_URL_TEST`; same skip rule), `server/src/users/password-hasher.spec.ts`

**Interfaces — Consumes:** `PrismaService` (Task 2), `normalizeEmail`, `PublicUser` (Task 1).
**Produces:**
```ts
export class PasswordHasher { hash(plain: string): Promise<string>; verify(hash: string, plain: string): Promise<boolean>;
  verifyAgainstDummy(plain: string): Promise<false> } // argon2id; dummy hash computed once at startup
export class UsersService {
  create(email: string, password: string): Promise<PublicUser>;      // email already normalized; throws ApiException 409 AUTH_EMAIL_TAKEN on unique violation
  verifyCredentials(email: string, password: string): Promise<PublicUser | null>; // unknown email → verifyAgainstDummy, returns null
  findById(id: string): Promise<PublicUser | null>;
}
```
- [ ] **Step 1: Failing tests** — hasher: `verify(await hash('matkhau2026'),'matkhau2026')===true`, wrong → `false`, hash starts with `$argon2id$`. Service: `create` returns `{id,email}` and DB row's `passwordHash !== 'matkhau2026'`; second `create` same email → `ApiException` status 409 code `AUTH_EMAIL_TAKEN`; `verifyCredentials` right → user, wrong password → `null`, unknown email → `null` **and** hasher `verifyAgainstDummy` was called (spy); `findById` unknown uuid → `null`; returned objects never have `passwordHash`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Unique violation detected by Prisma error code `P2002` (no pre-check query — keeps it race-free on double submit).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server): users service with argon2id hashing` (body: FR-01, FR-02, ADR-0003).

---

### Task 4: Token service + cookies + access guard

**Files:**
- Create: `server/src/auth/token.service.ts`, `server/src/auth/auth-cookies.ts`, `server/src/auth/access.guard.ts`, `server/src/auth/current-user.decorator.ts`
- Test: `server/src/auth/token.service.spec.ts`, `server/src/auth/auth-cookies.spec.ts`

**Interfaces — Consumes:** `Env` (Task 2). **Produces:**
```ts
export const ACCESS_TTL_SECONDS = 15 * 60, REFRESH_TTL_SECONDS = 30 * 24 * 3600;
export class TokenService {
  signAccess(userId: string): Promise<string>;    signRefresh(userId: string): Promise<string>;
  verifyAccess(token: string): Promise<{ userId: string } | null>;   // rejects tokens carrying `typ`, wrong secret, expired
  verifyRefresh(token: string): Promise<{ userId: string } | null>;  // requires typ === 'refresh', refresh secret
}
export function setAuthCookies(res: Response, env: Env, access: string, refresh: string): void;
export function clearAuthCookies(res: Response, env: Env): void; // Max-Age=0 with the same Path/Domain as when set
export const ACCESS_COOKIE = 'access_token', REFRESH_COOKIE = 'refresh_token', REFRESH_COOKIE_PATH = '/api/auth';
export class AccessGuard implements CanActivate {} // reads req.cookies.access_token → verifyAccess → req.userId; else ApiException 401 UNAUTHENTICATED
export const CurrentUserId: ParameterDecorator; // req.userId
```
- [ ] **Step 1: Failing tests** — `verifyAccess(await signAccess(id))` → `{userId:id}`; `verifyRefresh(await signRefresh(id))` → `{userId:id}`; **`verifyAccess(refreshToken) === null` and `verifyRefresh(accessToken) === null`** (invariant #13); token with `exp` 10 s in the past (sign with explicit `exp`) → `null` for both; token signed with another secret → `null`. Cookies (mock `res.cookie`/`res.clearCookie`): access → `{httpOnly:true, sameSite:'lax', path:'/', maxAge:900_000, secure:false}`; refresh → path `/api/auth`, maxAge `2_592_000_000`; with `NODE_ENV=production` `secure:true`; with `COOKIE_DOMAIN='.x.com'` both carry `domain`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with `@nestjs/jwt` (`JwtService.signAsync/verifyAsync`, explicit `secret` per call). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server): JWT access/refresh tokens, cookie helpers and access guard` (body: ADR-0004, invariant #13).

---

### Task 5: Auth endpoints + validation + rate limit

**Files:**
- Create: `server/src/auth/auth.module.ts`, `server/src/auth/auth.controller.ts`, `server/src/auth/auth.service.ts`, `server/src/auth/dto/credentials.dto.ts`
- Modify: `server/src/app.module.ts` (ThrottlerModule `[{ name: 'auth', ttl: 60_000, limit: 10 }]`, AuthModule, UsersModule)
- Test: `server/test/auth.e2e-spec.ts`

**Interfaces — Consumes:** Tasks 1–4. **Produces** (design §5.3):
`POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/refresh` · `POST /api/auth/logout` · `GET /api/auth/me`, responses `{ user: PublicUser }`.
`CredentialsDto { email: string; password: string }` — transform `email` with `normalizeEmail`; custom class-validator constraints call `emailError` / `passwordError` (login uses only `REQUIRED` + length ≤128 for password, so old rules never lock anyone out) and put the code into `fields`. Throttler guard only on register, login, refresh.

- [ ] **Step 1: Failing e2e tests** (fresh app + `resetDb` per `describe`; cookies read from `set-cookie`):
  - register `{email:' Minh.Tran@Outlook.com ', password:'matkhau2026'}` → 201 `{user:{id,email:'minh.tran@outlook.com'}}`, both cookies `HttpOnly`, refresh cookie `Path=/api/auth`, body has no `passwordHash`.
  - register same email again → 409 `AUTH_EMAIL_TAKEN`. Register `password:'abc'` → 400 `{code:'VALIDATION_FAILED', fields:{password:'PASSWORD_TOO_SHORT'}}`. **Register with a 10 000-char password → 400 `PASSWORD_TOO_LONG` in < 200 ms** (Review Focus 2).
  - **login `'  MINH.TRAN@outlook.com '` → 200** (Review Focus 1). Wrong password and unknown email → both 401 with identical body `{code:'AUTH_INVALID_CREDENTIALS'}`.
  - `/me` with access cookie → 200 user; without → 401 `UNAUTHENTICATED`; **with the refresh token placed in `access_token` → 401**.
  - expired access (crafted) + valid refresh → `/me` 401, then `/refresh` → 200 with two new cookies, then `/me` with new access → 200. **Access token sent as `refresh_token` → 401 `AUTH_REFRESH_INVALID`**. Expired refresh → 401 and both cookies cleared (`Max-Age=0`).
  - **Delete the user row, then `/refresh` with their valid refresh cookie → 401 `AUTH_REFRESH_INVALID` + cookies cleared** (Review Focus 5). `/me` with their still-valid access → 401.
  - logout → 204 with both cookies cleared; logout with no cookies → 204.
  - 11 × `POST /login` from one app instance → 11th is 429 `{code:'RATE_LIMITED', retryAfterSeconds: >0}`.
- [ ] **Step 2:** Run `pnpm --filter server test:e2e` → FAIL.
- [ ] **Step 3:** Implement. `AuthService.register/login` → `UsersService` → `TokenService` → controller sets cookies via `setAuthCookies` (`@Res({ passthrough: true })`). Controller never imports Prisma (invariant #3).
- [ ] **Step 4:** Run all server suites → PASS. `pnpm --filter server lint && pnpm --filter server type-check` clean.
- [ ] **Step 5:** Commit `feat(auth): register, login, refresh, logout and me endpoints` (body: FR-01, FR-02, NFR-SEC-03, ADR-0004).

---

### Task 6: Client skeleton — tokens, fonts, i18n, API client

**Files:**
- Create: `client/` via `create-next-app` (TS, App Router, Tailwind, ESLint, no `src/`), `client/.env.example` (`NEXT_PUBLIC_API_URL=http://localhost:5400/api` — public on purpose, it is a URL, not a secret), `client/app/globals.css` (Tailwind theme from `MASTER.md`: every colour, provider colour, radius, shadow, text size), `client/app/layout.tsx` (`lang="vi"`, Be Vietnam Pro + JetBrains Mono via `next/font/google` with `vietnamese` subset), `client/i18n/request.ts` (single locale `vi`), `client/messages/vi.json`, `client/components/ui/*` (shadcn init + `button`, `input`, `label`, `sheet`), `client/lib/api.ts`, `client/lib/server-api.ts`, `client/lib/safe-next.ts`, `client/lib/error-message.ts`, `client/vitest.config.ts`
- Test: `client/lib/api.test.ts`, `client/lib/safe-next.test.ts`, `client/lib/error-message.test.ts`

**Interfaces — Consumes:** `ApiErrorBody`, `ErrorCode`, `FieldErrorCode`, `ERROR_CODES`, `FIELD_ERROR_CODES`, `PublicUser` (Task 1); endpoints (Task 5). **Produces:**
```ts
// api.ts (browser)
export class ApiError extends Error { status: number; body: ApiErrorBody | null } // body null = network failure / non-JSON
export function apiFetch<T>(path: string, init?: RequestInit): Promise<T>;
  // credentials:'include', JSON; on 401 (except /auth/login|register|refresh) → refreshOnce() → retry once;
  // refresh failed → redirectToLogin(); network error → ApiError(status 0, body null)
export function refreshOnce(): Promise<boolean>; // single-flight: concurrent callers share one in-flight POST /auth/refresh
export function redirectToLogin(): void;          // window.location.assign(`/login?next=${encodeURIComponent(path+search)}`)
// server-api.ts (server components only)
export function getCurrentUser(): Promise<PublicUser | null>; // GET /auth/me forwarding the access_token cookie via next/headers; cache: 'no-store'
// safe-next.ts
export function safeNext(raw: string | null | undefined): string;
// error-message.ts
export function errorKey(code: ErrorCode | FieldErrorCode): `errors.${string}`;
```
- [ ] **Step 1: Failing tests** — `safeNext`: `'/c/123'→'/c/123'`, `null→'/'`, **`'//evil.com'`, `'https://evil.com'`, `'/\\evil.com'`, `'/login'`, `'/register?next=/'` → `'/'`** (Review Focus 4). `errorKey`: **every** code in `ERROR_CODES` and `FIELD_ERROR_CODES` maps to a key that exists in `vi.json`. `api.ts` (mock `fetch`): 401 on `/auth/me` → one call to `/auth/refresh` → retried `/auth/me` resolves; **three parallel 401s → exactly one `/auth/refresh` call**, all three retried; refresh 401 → `redirectToLogin` called once, promise rejects with `ApiError` 401; 401 on `/auth/login` → no refresh, rejects with body `{code:'AUTH_INVALID_CREDENTIALS'}`; `fetch` throws `TypeError` → rejects `ApiError` status 0 body null; every request has `credentials:'include'` (invariant #12).
- [ ] **Step 2:** Run `pnpm --filter client test` → FAIL. **Step 3:** Implement. **Step 4:** PASS; `pnpm --filter client build` succeeds.
- [ ] **Step 5:** Commit `feat(client): Next.js skeleton with design tokens, i18n and refreshing API client` (body: ADR-0001, ADR-0004, NFR-I18N-01, invariant #12).

---

### Task 7: Auth layout + animated preview

**Files:**
- Create: `client/app/(auth)/layout.tsx`, `client/components/auth/auth-shell.tsx`, `client/components/auth/auth-preview.tsx` (client), `client/components/auth/provider-strip.tsx`, `client/components/brand-mark.tsx`
- Test: `client/components/auth/auth-preview.test.tsx`

**Interfaces — Produces:** `<AuthShell>{form}</AuthShell>` — split ≥1024px (form left, preview ~56% right on `--color-background`), below 1024px form only with `<ProviderStrip/>` above the heading. `<AuthPreview/>` is `aria-hidden`; plays the mockup's script (3 turns: Gemini → Groq → OpenRouter, user bubble → 3-dot "thinking" ~1.1 s → word-by-word reply with rail growing → model name fades in → next; hold ~2.6 s → fade → restart). Script text lives in `vi.json`. Timers cleared on unmount.

- [ ] **Step 1: Failing tests** — with `matchMedia('(prefers-reduced-motion: reduce)')` true: renders all 5 messages immediately, no timers scheduled; with it false and fake timers: first render shows only the first user bubble; after advancing to the end of the script + hold + fade the content restarts with one user bubble; unmount clears timers (no act warnings / pending timers).
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(client): auth layout with animated provider preview` (body: MASTER §Auth, §Motion).

---

### Task 8: Login and register pages

**Files:**
- Create: `client/app/(auth)/login/page.tsx`, `client/app/(auth)/register/page.tsx`, `client/components/auth/login-form.tsx`, `client/components/auth/register-form.tsx`, `client/components/auth/password-field.tsx`, `client/components/auth/password-rules.tsx`, `client/components/auth/form-alert.tsx`
- Test: `client/components/auth/login-form.test.tsx`, `client/components/auth/register-form.test.tsx`

**Interfaces — Consumes:** `apiFetch`, `ApiError`, `safeNext`, `errorKey`, `getCurrentUser`, `checkPassword`, `passwordError`, `emailError`, `normalizeEmail`. Pages: server component; `getCurrentUser()` non-null → `redirect(safeNext(searchParams.next))`; else render `<AuthShell><LoginForm next=…/></AuthShell>`. Forms on success → `router.replace(safeNext(next))` + `router.refresh()`.

Copy (in `vi.json`) follows the approved mockup: login title "Chào mừng trở lại", lead "Đăng nhập để tiếp tục các cuộc chat đã lưu.", form error title "Không đăng nhập được" + "Email hoặc mật khẩu không đúng. Kiểm tra lại rồi thử lần nữa."; register title "Tạo tài khoản", lead "Miễn phí. Chat với Gemini, Groq và OpenRouter trong một chỗ.", mismatch "Hai mật khẩu chưa khớp", rules "Ít nhất 8 ký tự" / "Có chữ và số" / "Không trùng với email"; network "Không kết nối được máy chủ. Thử lại."; 429 "Thử quá nhiều lần. Thử lại sau {seconds} giây."

- [ ] **Step 1: Failing tests** (mock `apiFetch`):
  - Login 401 `AUTH_INVALID_CREDENTIALS` → alert (`role="alert"`) with the generic copy; email kept; password emptied; password input focused.
  - Login network error (`ApiError` status 0) → network alert; submit button enabled again.
  - Login 429 with `retryAfterSeconds: 42` → text contains `42`.
  - **Register: double-click submit → `apiFetch` called once; button `disabled` + `aria-busy` while pending** (Review Focus 3).
  - Register: typing `matkhau2026` marks rules 1 and 2 ok (`data-ok="true"`); confirm `matkhau202` → "Hai mật khẩu chưa khớp" linked via `aria-describedby`, no request sent.
  - Register 409 `AUTH_EMAIL_TAKEN` → error under email field with a link to `/login`.
  - Password field toggle: button `aria-label` flips "Hiện mật khẩu" ↔ "Ẩn mật khẩu", input `type` flips.
- [ ] **Step 2:** FAIL → **Step 3:** implement per `MASTER.md` §Inputs/§Auth (48px inputs with leading Lucide icon, focus = primary border + 3px glow) → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(auth): login and register pages` (body: FR-01, FR-02, US-01).

---

### Task 9: Protected app shell + session gate + logout

**Files:**
- Create: `client/app/(app)/layout.tsx`, `client/app/(app)/page.tsx`, `client/components/app/session-gate.tsx` (client), `client/components/app/app-shell.tsx` (client), `client/components/app/sidebar.tsx`, `client/components/app/top-bar.tsx`, `client/components/app/logout-button.tsx`
- Test: `client/components/app/session-gate.test.tsx`, `client/components/app/app-shell.test.tsx`

**Interfaces — Consumes:** `getCurrentUser`, `refreshOnce`, `apiFetch`, `PublicUser`. **Produces:**
- `(app)/layout.tsx`: `user = await getCurrentUser()`; `null` → render **only** `<SessionGate/>` (no children); else `<AppShell user={user}>{children}</AppShell>`.
- `<SessionGate/>`: on mount `refreshOnce()` → true → `router.refresh()`; false → `router.replace('/login?next=' + encodeURIComponent(current path))`. Renders a centred spinner with `aria-label` from `vi.json`.
- `<AppShell user>`: sidebar 272px fixed ≥1024px; below that a top bar with ☰ opening a shadcn `Sheet` (left, 300px, scrim; closes on Esc / outside / ✕; focus trapped). Sidebar: brand, "Cuộc chat mới" row (selected state, no bg/border), "Chưa có cuộc chat nào", footer avatar (first letter of email, uppercase) + email + `<LogoutButton/>`.
- `<LogoutButton/>`: `POST /auth/logout` → `router.replace('/login')`; on network failure still navigate to `/login` (cookies may remain; acceptable, logged as no-op).
- `(app)/page.tsx`: greeting "Hôm nay bạn cần gì?" centred — no composer (part 2).

- [ ] **Step 1: Failing tests** — SessionGate: `refreshOnce` resolves true → `router.refresh` called, `replace` not; false while at `/c/abc?x=1` → `replace('/login?next=%2Fc%2Fabc%3Fx%3D1')`. AppShell: renders the email and avatar letter `M` for `minh.tran@outlook.com`; ☰ button has `aria-label` "Mở lịch sử chat" and opens a dialog containing "Cuộc chat mới"; Esc closes it and focus returns to ☰; logout click → `apiFetch('/auth/logout', {method:'POST'})` then `replace('/login')`.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS; `pnpm -r test`, `pnpm -r lint`, `pnpm -r type-check` clean.
- [ ] **Step 5:** Commit `feat(client): protected app shell with session gate and logout` (body: FR-03, US-01, ADR-0004).

---

### Task 10: Look at the running app, then docs

**Files:**
- Create: `CLAUDE.md` (root, English: product summary; command table for root / `shared` / `server` / `client`; ports; "run both: `pnpm --filter @ai-chatbot/shared dev`, `pnpm --filter server start:dev`, `pnpm --filter client dev`"), `README.md` (what it is, setup, `## Features` with one bullet: "Email + password accounts with persistent JWT sessions and an app shell that works from phone to desktop.")
- Modify: `docs/02-requirements/scope.md` (FR-01, FR-02, FR-03 → `xong`), `docs/01-product/glossary.md` (`User` / Người dùng — first real term; state 🟡), `docs/04-state/backlog.md` (§Đang làm → part 2 next), `docs/README.md` status rows for every header changed (by hand — no script)

- [ ] **Step 1:** Start Postgres, server, client. Using Playwright MCP (chrome-devtools MCP as fallback) at **375, 768, 1024, 1440**: `/login` default + error, `/register` with rules + mismatch, register a real account, the shell, drawer open (<1024), logout. Screenshot each; compare with mockup v5 screens 2, 6, 8–10. Keyboard: Tab through each form and the drawer; focus always visible. Emulate `prefers-reduced-motion: reduce` once on `/login` at 1440.
- [ ] **Step 2:** Fix every divergence. Any divergence kept on purpose → say exactly where in the conversation and push an updated screen to the visual companion; a real decision → ADR.
- [ ] **Step 3:** Expire the access cookie manually (delete `access_token` in DevTools) on `/` → page shows the gate briefly, then the shell (refresh worked). Delete both cookies → `/login?next=%2F`.
- [ ] **Step 4:** Write the docs listed above. Verify from a clean clone of the branch: follow `CLAUDE.md` only → app runs.
- [ ] **Step 5:** Commit `docs: commands, features and scope status for part 1` (body: FR-01…03 → xong).
- [ ] **Step 6:** Whole-branch review → `superpowers:verification-before-completion` → `superpowers:finishing-a-development-branch`: PR `feat/auth` → `main`, merge, then part 2 starts from the fresh `main`.
