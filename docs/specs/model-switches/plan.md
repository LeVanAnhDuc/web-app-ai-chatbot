# Admin bật tắt model — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin switches a model off and no account can see or use it from the next turn on.

**Architecture:** A table holds one row per model that is off. `ModelSwitchesService` wraps the key-only `ModelCatalog`; everything that picks a model for a turn asks the service. The admin area gets a "Model" section.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL, Next.js 16, React Query, next-intl.

**Spec:** `docs/specs/model-switches/design.md`

## Global Constraints

- Both `/admin` guards on every admin route (invariant 25); no write before the model is checked (invariant 24).
- Every string in `vi` and `en`. Tokens from `MASTER.md` only. Switch hit area 44px.
- Migrations only go forward. Never commit to `main`.

## Review Focus

- Two admins switch off the last two models at once: exactly one is refused (Task 1).
- A chosen model that is on fails, and the first stand-in is off: the next one answers (Task 2).
- An answer that waits for approval, its model switched off: refused, nothing runs, still waiting (Task 2).
- An old answer of a model that is off: label and colour stay (Task 3).
- Every model with a key was switched off, then keys changed: `/models` is empty, and an admin can still switch one on (Task 1).

### Task 1: Switches on the server

**Files:** `shared/src/{chat,errors,usage}.ts`, `server/prisma/schema.prisma` + migration `20261231090000_disabled_models`, `server/src/modules/ai/{model-switches.service,ai.module,models.controller}.ts`, `server/src/modules/admin/{admin.controller,admin.module}.ts`, `server/src/modules/admin/dto/models.dto.ts`, `server/test/utils/db.ts`, `server/test/admin/admin-models.e2e-spec.ts`, `server/test/ai/models.e2e-spec.ts`

**Produces:** `ModelSwitch { modelId, label, provider, enabled, hasKey }`; `ModelList { models: ModelInfo[]; off: ModelInfo[] }`; error code `LAST_MODEL`; `ModelSwitchesService.available(): Promise<ModelInfo[]>`, `.resolve(id)` (as the catalog, async), `.list(): Promise<ModelList>`, `.switches(): Promise<ModelSwitch[]>`, `.set(id, enabled): Promise<void>`

- [x] Failing e2e tests: guards, list, off and on, unknown / keyless / bad body 400, last model 409, two at once
- [x] Migration, service, routes; tests pass
- [x] Commit

### Task 2: Every turn asks the switches

**Files:** `server/src/modules/chat/{chat,compare,chat-approval}.service.ts`, `server/src/modules/projects/projects.service.ts`, `server/src/modules/usage/usage.service.ts`, their modules and specs

**Consumes:** `available()`, `resolve(id)`

- [x] Failing e2e tests: chat and compare refused with nothing stored, no stand-in, approval left waiting, project default refused, usage hides it
- [x] Swap `ModelCatalog` for `ModelSwitchesService` there; tests pass
- [x] Commit

### Task 3: Names of models that are off

**Files:** `client/src/requests/models.ts`, `client/src/hooks/useModels.ts`, `client/src/components/Chat/mains/ChatView/index.tsx`, tests

**Produces:** `useModels()` also returns `named: ModelInfo[]`: `models`, then `off`. For labels only.

- [x] Failing tests: hook, and an old answer of an off model shows its label
- [x] Implement; tests pass; commit

### Task 4: The "Model" section

**Files:** `client/src/views/Admin/mains/ModelSwitches/{index,ModelSwitches.test}.tsx`, `client/src/views/Admin/index.tsx`, `client/src/layouts/ConsoleShell/index.tsx`, `client/src/hooks/useAdmin.ts`, `client/src/requests/admin.ts`, `client/src/constants/queryKeys.ts`, `client/src/locales/{vi,en}/{admin,errors}.json`

- [x] Failing tests: groups and states, switching, failure keeps the switch and says so, last one locked, keyless locked, 404 shows "no longer an admin"
- [x] Implement as the approved mockup; tests pass; commit

### Task 5: Docs and the running app

- [x] ADR-0033, scope FR-49, US-07, glossary, architecture, invariant 40, MASTER, backlog, README
- [x] Look at 375 / 768 / 1024 / 1440, light and dark, keyboard
- [x] Lint, type-check, all tests; review of the branch
