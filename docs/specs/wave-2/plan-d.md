# Wave 2 · D · Projects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one implementer per group, in its own worktree; an independent reviewer checks the whole branch). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user keep separate bodies of work, each with its own instructions, documents, default model and conversations.

**Architecture:** A `projects` module owns projects and documents. A conversation is bound to a project when it is created and never moves. The chat service loads the project fresh on every turn and passes it to the existing `buildSystemPrompt`. The project page reuses `ChatView` the way `/` does.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 18, AI SDK 7, Next.js 16, React 19, Tailwind 4, TanStack Query 5, radix-ui, next-intl, vitest.

**Spec:** `docs/specs/wave-2/design.md` (sections marked D, plus §2, §3, §4, §5, §8, §9). Read `docs/03-design/invariants.md` and `docs/design-system/ai-chatbot/MASTER.md` first. Approved mockup: `.superpowers/brainstorm/1701-1798035083/content/wave2-v6.html` in the main checkout.

## Global Constraints

- Branch `feat/projects`, worktree `.worktrees/projects/`, branched from the freshest `origin/main`. Never touch `main`, another worktree, or the databases `aichatbot` / `aichatbot_test`.
- Own environment: server `:5440`, client `:3440` (`next dev -p 3440`), databases `aichatbot_w4` and `aichatbot_w4_test`. Copy the main checkout's `server/.env`, change `PORT`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_TEST`; client `.env.local` points at `:5440`. Never print or commit env values.
- Migrations only add; a merged migration is never edited.
- `userId` comes from the access token; another user's id answers `404`. Every new endpoint has a cross-user e2e test and a 401 test.
- Every visible string is in `client/messages/vi.json`, Vietnamese, sentence case. Colours, type, spacing from `MASTER.md`; Lucide icons; touch targets at least 44px; visible focus; `prefers-reduced-motion` respected.
- Never log message, instruction or skill text (NFR-SEC-02). Provider models are always mocked in tests.
- Before using a library API not already used in this repo, check its current docs or its installed types.
- TDD: failing test, see it fail, implement, see it pass, commit. Conventional Commits, English subject; the body explains why. Do not bypass husky.

## Review Focus

- A project deleted in another tab while a chat in it is open or streaming: the user is told the chat is gone, no unhandled error, nothing is re-created. (Tasks 3, 5)
- The first message sent from the project page, then a reload of `/c/<id>`: still in the project, still with its instructions. (Tasks 3, 5)
- A `.txt` file saved as UTF-16 or Windows-1258: a clear error, no garbled text stored. (Task 4)
- Turning "Dùng cả chỉ dẫn chung" off and sending at once: the very next answer already ignores the account instructions. (Tasks 3, 4)
- Two projects with documents of the same name, two chats answered at the same time: each prompt holds only its own project's text. (Task 3)

---

### Task 1: Project and document API

**Files:** Modify `server/prisma/schema.prisma`, `server/src/app.module.ts`, `shared/src/{errors,index}.ts`. Create migration `add_projects`, `shared/src/projects.ts`, `server/src/projects/{projects.module,projects.controller,projects.service,project-cursor}.ts` + dto, `server/test/projects.e2e-spec.ts`.

**Interfaces — Produces (shared):**
```ts
export interface ProjectSummary { id: string; name: string; description: string; updatedAt: string; conversationCount: number; documentCount: number }
export interface ProjectDocumentInfo { id: string; name: string; charCount: number; createdAt: string }
export interface ProjectDetail extends ProjectSummary { instructions: string; useAccountInstructions: boolean; defaultModelId: string | null; documents: ProjectDocumentInfo[]; documentChars: number }
```
Constants `PROJECT_NAME_MAX = 100`, `PROJECT_DESCRIPTION_MAX = 200`, `PROJECTS_MAX = 50`, `DOCUMENTS_MAX = 20`, `DOCUMENTS_CHARS_MAX = 20000`, `DOCUMENT_NAME_MAX = 120`; project instructions use `INSTRUCTIONS_MAX`. Field code `DOCUMENTS_TOO_LONG`. Service `ProjectsService.findOwned(userId, id)`, `loadForPrompt(projectId): Promise<{ useAccountInstructions: boolean; instructions: string; documents: { name: string; content: string }[] } | null>`, `touch(projectId)`.

- [ ] **Step 1: Failing tests** — create with name only; empty name, 101-character name, 201-character description → 400; list newest `updatedAt` first, 25 projects page 20 + 5, counts right with no query per row; detail never contains document content; PATCH each field alone, `useAccountInstructions` default `true`, `defaultModelId` unknown → 400, `null` clears it; 51st project and 21st document → 409 `LIMIT_REACHED`, also when two creates run in parallel at the limit; documents of 12 000 + 8 001 characters → 400 `fields.content = DOCUMENTS_TOO_LONG`, two parallel 12 000 → exactly one is stored; code points counted after U+0000 removal and trim; deleting a project removes its documents and conversations and nothing else; every endpoint 401 without a cookie and 404 for another user, including a document id used under a different own project.
- [ ] **Step 2:** `pnpm --filter @ai-chatbot/server test:e2e projects` → FAIL. **Step 3:** Implement; limits are checked in a transaction that locks the user row (projects) or the project row (documents). **Step 4:** PASS. **Step 5:** Commit `feat(projects): projects and documents API`.

### Task 2: Conversations know their project

**Files:** Modify `server/src/conversations/{conversations.service,conversations.controller}.ts` + list dto, `server/src/search/search.service.ts`, `shared/src/chat.ts`, `server/test/{conversations-history,search}.e2e-spec.ts`.

**Interfaces — Produces:** `GET /conversations?projectId=` · `project: { id: string; name: string } | null` on `GET /conversations/:id` and on `title` / `message` hits · `SearchHit` gains `{ kind: 'project'; id: string; name: string; matches: [number, number][]; conversationCount: number }`, ordered before `title`.

- [ ] **Step 1: Failing tests** — the plain list holds no project conversation, `?projectId=` holds only that project's, another user's project → 404; paging in both; search returns project hits first and pages across the three kinds without duplicates; renaming a project updates its hits; a conversation inside a project is found and carries its project; another user's project is never found.
- [ ] **Step 2:** FAIL → **Step 3:** implement; list index becomes `(userId, projectId, lastMessageAt desc, id desc)` → **Step 4:** PASS → **Step 5:** Commit `feat(projects): list and search conversations by project`.

### Task 3: Chat inside a project

**Files:** Modify `shared/src/chat.ts` (`ChatRequestBody.projectId?: string`), `server/src/chat/{chat-request.dto,chat.service,chat.module,system-prompt}.ts`. Test `server/test/chat-projects.e2e-spec.ts`.

- [ ] **Step 1: Failing tests** — `isNew` with `projectId` binds the conversation; another user's or unknown project → 404, nothing stored; a later `projectId` in the body is ignored; the model call gets account, project, documents, skill in spec §5 order; `useAccountInstructions: false` leaves the account part out, also without project instructions; conversations of project X, project Y and no project answered at the same time never see each other's text; instructions or documents changed between turns apply at once; regenerate and edit use the project too; sending updates `Project.updatedAt`; project deleted while the answer streams → the stream ends cleanly, nothing is left behind.
- [ ] **Step 2:** FAIL → **Step 3:** implement; project and account settings are read inside the lock on each turn → **Step 4:** PASS → **Step 5:** Commit `feat(projects): answer with the project's instructions and documents`.

### Task 4: Project pages

**Files:** Create `client/app/(app)/projects/page.tsx`, `client/app/(app)/projects/[id]/page.tsx`, `client/components/projects/{project-grid,project-dialog,project-header,instructions-card,documents-card,document-dialog,default-model-card,delete-project-dialog}.tsx`, `client/lib/{projects,read-text-file}.ts`, tests. Modify `client/components/app/{sidebar,search-dialog}.tsx`, `client/lib/search.ts`, `client/components/settings/instructions-form.tsx` (hint text), `client/messages/vi.json`.

**Interfaces — Produces:** `useProjects()` (key `['projects']`), `useProject(id)` (key `['projects', id]`), mutations for each endpoint · `readTextFile(file: File): Promise<{ ok: true; name: string; text: string } | { ok: false; reason: 'type' | 'encoding' | 'too-large' }>`.

- [ ] **Step 1: Failing tests** — "Project" row in the sidebar, selected on `/projects`, on a project and inside its chats; grid, empty state, create opens the new project; instructions card: edit, counter, save failure keeps the text; switch on shows a 3-line preview and "Xem và sửa trong Cài đặt", off shows "Đang tắt. AI chỉ theo chỉ dẫn của project này.", no account instructions shows "Bạn chưa có chỉ dẫn chung" with the write button and no switch, a failed toggle goes back with a toast; documents: `.txt` and `.md` fill the form for review, other types and invalid UTF-8 are refused with a reason, the meter shows "8.200 / 20.000 ký tự", over the limit disables "Thêm" with the reason; delete dialog names the number of conversations and documents; search shows the group "Project" and opens the project; Settings hint "Áp dụng cho mọi cuộc chat, trừ project đã tắt."
- [ ] **Step 2:** FAIL → **Step 3:** implement; right column 320px from 1024px, below the conversations under that; `TextDecoder('utf-8', { fatal: true })`, refuse files above 200 KB before reading → **Step 4:** PASS → **Step 5:** Commit `feat(projects): project pages`.

### Task 5: Chat from a project page

**Files:** Modify `client/components/chat/{new-chat,chat-view}.tsx`, `client/lib/{chat-transport,models,conversations}.ts`, `client/components/app/top-bar.tsx`, `client/app/(app)/c/[id]/page.tsx`, tests. Create `client/components/projects/{project-chat,project-conversations}.tsx`.

**Interfaces — Produces:** `ChatViewProps.project: { id: string; name: string; defaultModelId: string | null } | null` · `initialModel(input: { models, lastAnswerModelId, projectDefault, globalChoice })`, a pure function.

- [ ] **Step 1: Failing tests** — sending from the project page keeps the stream while the URL becomes `/c/<id>`, and the page turns into the chat; the first request carries `projectId`; the conversation appears in the project's list, never in the sidebar list; top bar `<project> / <title>` with the project as a link, truncated on phones; new chat starts on the project default; a reopened chat uses the last answer's model, else the project default, else the global choice; changing the model in a project leaves the global choice alone; Back from the chat returns to the project page with an empty composer; rename and delete in the project's list; deleting the open conversation returns to the project; a deleted project shows the existing "không còn" state.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS, existing chat tests too → **Step 5:** Commit `feat(projects): chat inside a project`.

### Task 6: Look, document, verify

- [ ] **Step 1:** Run server and client on this group's ports. With Playwright MCP at 375 / 768 / 1024 / 1440 check: empty, one and many projects, long names, all three states of the instructions card, adding a real `.md` file, chat from the project page, the breadcrumb, search with project hits. Compare with the mockup; fix divergences or list them in the PR body.
- [ ] **Step 2:** Docs in the same branch: `scope.md` FR-18, FR-19 → `xong` (and drop the note on FR-12), `journeys.md` US-04, `glossary.md`, `architecture.md` (module `projects`), `nfr.md` PII table, `backlog.md` (system prompt outside the 24 000 budget, worst case about 52 000 characters), `MASTER.md`, README `## Features`. Add `docs/decisions/0009-project-documents-sent-whole.md` from `_template.md` and its row in `docs/decisions/README.md`; sync changed headers into `docs/README.md`. Deliberate shortcuts go to `backlog.md` §Nợ kỹ thuật.
- [ ] **Step 3:** `pnpm test && pnpm --filter @ai-chatbot/server test:e2e && pnpm lint && pnpm type-check && pnpm build`. Expected: all pass, no e2e suite skipped.
- [ ] **Step 4:** Commit `docs: wave 2 group D scope, decision and features`.
