# CLAUDE.md

Guidance for Claude Code in this repository. Project methodology (docs contract, feature
workflow, design routing) lives in `.claude/CLAUDE.md` (Vietnamese, local to this workspace);
this file is the English command reference.

## What this is

**AI Chatbot** — a ChatGPT-style app where a signed-in user chats with several free AI
providers (Gemini, Groq, OpenRouter, Cloudflare Workers AI, Vaaya) in one box, can switch model mid-conversation, and keeps
every conversation per account. Auth + app shell, chat and history (parts 1 to 3) are done, and
so is wave 2: search, message paging and editing, instructions and skills, projects, comparing
two models.
Scope and status: `docs/02-requirements/scope.md`, `docs/04-state/backlog.md`.

A pnpm 10 monorepo (Node >= 22), no Docker:

| Package | Path | Stack |
| --- | --- | --- |
| `@ai-chatbot/shared` | `shared/` | TypeScript, built with tsup (ESM + CJS + d.ts). Error codes, password rules, DTO types shared by both sides |
| `@ai-chatbot/server` | `server/` | NestJS 12 + Prisma 7 + PostgreSQL, JWT cookies, argon2id |
| `@ai-chatbot/client` | `client/` | Next.js 16 (React 19) + Tailwind 4 + shadcn/ui + next-intl (Vietnamese, English) |

## Ports and datastores

| Service | Port | Notes |
| --- | --- | --- |
| server | `:5400` | API under `/api`, PostgreSQL via `DATABASE_URL` |
| client | `:3400` | `NEXT_PUBLIC_API_URL` points at `http://localhost:5400/api` |

`server/.env` `CLIENT_ORIGIN` must equal the browser origin exactly (scheme + host + port, no
trailing slash) or every POST is refused with 403 `FORBIDDEN_ORIGIN` (ADR-0005).

## Setup

```bash
pnpm install --frozen-lockfile      # also runs `prisma generate` for the server
cp server/.env.example server/.env  # fill DATABASE_URL and two different 32+ char JWT secrets
cp client/.env.example client/.env.local
pnpm build:shared                   # shared must be built before server/client scripts run
pnpm --filter @ai-chatbot/server prisma:migrate   # creates the database if missing
```

## Commands

Root (run from the repo root):

| Command | What it does |
| --- | --- |
| `pnpm build` | build `shared` once, then every package |
| `pnpm test` | build `shared` once, then `pnpm -r test` |
| `pnpm type-check` | build `shared` once, then type-check every package |
| `pnpm lint` | lint every package |
| `pnpm build:shared` | build only `shared` |

Per package (`pnpm --filter <name> <script>`; `shared` must already be built):

| Package | Script | What it does |
| --- | --- | --- |
| `@ai-chatbot/shared` | `dev` | tsup watch — keep running while editing shared |
| `@ai-chatbot/shared` | `test` · `type-check` | vitest · `tsc --noEmit` |
| `@ai-chatbot/server` | `start:dev` | Nest watch mode on :5400 |
| `@ai-chatbot/server` | `test` · `test:e2e` | unit specs · DB-backed e2e + integration (needs `DATABASE_URL_TEST`, otherwise they skip) |
| `@ai-chatbot/server` | `lint` · `type-check` · `format` | oxlint (type-aware) · `tsc --noEmit` · prettier |
| `@ai-chatbot/server` | `prisma:migrate` | `prisma migrate dev` |
| `@ai-chatbot/client` | `dev` | Next dev server on :3400 |
| `@ai-chatbot/client` | `build` · `start` | production build · serve it on :3400 |
| `@ai-chatbot/client` | `test` · `lint` · `format` · `type-check` | vitest (jsdom) · eslint · prettier · `tsc --noEmit` |

Run everything locally, in three terminals (the `shared dev` watcher builds `dist` on start,
so wait for its first build before starting the other two):

```bash
pnpm --filter @ai-chatbot/shared dev
pnpm --filter @ai-chatbot/server start:dev
pnpm --filter @ai-chatbot/client dev
```

## Conventions

- Never commit to `main`; work in a worktree under `.worktrees/<feature>/`. Conventional
  Commits, English subject. Husky runs lint-staged on commit (ESLint and
  Prettier fixes on staged client files, then `scripts/type-check-staged.mjs`: type-checks every package, rebuilding `shared` only if `shared/dist` is missing or a
  non-test file under `shared/src` is newer than it) — do not bypass it. Committing is safe while the `shared dev` watcher runs.
- Do not run two things that rebuild `shared` at the same time (`tsup --clean` empties
  `dist`). One way to work: build it once (`pnpm build:shared`, or let the root `build` /
  `test` / `type-check` do it) before any server/client command; no package script rebuilds
  it for you. While `shared dev` (watch) is running, do not run those root scripts — use the
  per-package ones (`pnpm --filter <name> test`) instead, or stop the watcher first.
- Every user-visible string lives in `client/src/locales/vi/` and `client/src/locales/en/`, one file per
  namespace, the same keys in both (NFR-I18N-01; a test compares them).
- Client code: one folder per screen in `client/src/views/`, imports go one way
  (`app` > `views` > `layouts`, `components` > `contexts`, `hooks` > `requests` > `libs`), enforced by ESLint (ADR-0016).
- Docs: read `docs/README.md` first; IDs (`US-`, `FR-`, `NFR-`, `ADR-`) are the traceability
  layer. Design tokens: `docs/design-system/ai-chatbot/MASTER.md`.
