# Wave 2 · C · Instructions, skills and the new composer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one implementer per group, in its own worktree; an independent reviewer checks the whole branch). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user tell the AI how to answer, save reusable skills and call one with `/`, inside the approved composer and account menu.

**Architecture:** A pure `buildSystemPrompt` composes the prompt per turn. Skills are rows owned by the user and are copied onto the message that uses them. The composer becomes one bordered row with the model picker beneath it.

**Tech Stack:** NestJS 12, Prisma 7, PostgreSQL 18, AI SDK 7, Next.js 16, React 19, Tailwind 4, TanStack Query 5, radix-ui, next-intl, vitest.

**Spec:** `docs/specs/wave-2/design.md` (sections marked C, plus §2, §3, §4, §8, §9). Read `docs/03-design/invariants.md` and `docs/design-system/ai-chatbot/MASTER.md` first. Approved mockup: `.superpowers/brainstorm/1701-1798035083/content/wave2-v6.html` in the main checkout.

## Global Constraints

- Branch `feat/skills`, worktree `.worktrees/skills/`, branched from the freshest `origin/main`. Never touch `main`, another worktree, or the databases `aichatbot` / `aichatbot_test`.
- Own environment: server `:5430`, client `:3430` (`next dev -p 3430`), databases `aichatbot_w3` and `aichatbot_w3_test`. Copy the main checkout's `server/.env`, change `PORT`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DATABASE_URL_TEST`; client `.env.local` points at `:5430`. Never print or commit env values.
- Migrations only add; a merged migration is never edited.
- `userId` comes from the access token; another user's id answers `404`. Every new endpoint has a cross-user e2e test and a 401 test.
- Every visible string is in `client/messages/vi.json`, Vietnamese, sentence case. Colours, type, spacing from `MASTER.md`; Lucide icons; touch targets at least 44px; visible focus; `prefers-reduced-motion` respected.
- Never log message, instruction or skill text (NFR-SEC-02). Provider models are always mocked in tests.
- Before using a library API not already used in this repo, check its current docs or its installed types.
- TDD: failing test, see it fail, implement, see it pass, commit. Conventional Commits, English subject; the body explains why. Do not bypass husky.

## Review Focus

- Vietnamese input (Telex) while the slash menu is open: the Enter that commits the word does not pick a skill. (Task 4)
- Pasting a path such as `/usr/bin/node chạy lỗi`: it is sent as plain text. (Task 4)
- A skill deleted in another tab, then used here: clear message, the typed text is not lost. (Task 4)
- Leaving Settings with unsaved instructions: the user is asked first. (Task 5)
- An instruction made only of spaces or line breaks: saved as empty, no system prompt sent. (Tasks 1, 2)

---

### Task 1: Instructions and skills API

**Files:** Modify `server/prisma/schema.prisma`, `server/src/users/*`, `server/src/app.module.ts`, `shared/src/{errors,index}.ts`. Create migration `add_instructions_skills`, `shared/src/settings.ts`, `server/src/settings/{settings.module,settings.controller}.ts` + dto, `server/src/skills/{skills.module,skills.controller,skills.service}.ts` + dto, `server/test/{settings,skills}.e2e-spec.ts`.

**Interfaces — Produces:** shared `INSTRUCTIONS_MAX = 2000`, `SKILL_NAME = /^[a-z0-9-]{1,32}$/`, `SKILL_DESCRIPTION_MAX = 120`, `SKILL_INSTRUCTIONS_MAX = 4000`, `SKILLS_MAX = 50`, `cleanText(raw): string` (drop U+0000, trim), `codePointLength(s): number`, `interface Skill { id; name; description; instructions }` · error codes `LIMIT_REACHED`, field codes `TEXT_TOO_LONG`, `NAME_INVALID`, `NAME_TAKEN`, `SKILL_NOT_FOUND` · `UsersService.getInstructions(userId)`, `setInstructions(userId, text)` · `SkillsService.findOwned(userId, id): Promise<Skill | null>`.

- [ ] **Step 1: Failing tests** — instructions default `''`; 2000 code points of emoji accepted, 2001 → 400; spaces only → `''`; skill create / list by name / update / delete; `Dich`, `dịch`, 33 characters → `NAME_INVALID`; duplicate → 409 `NAME_TAKEN`, while another user may use the same name; renaming to its own name works; 51st skill → 409 `LIMIT_REACHED`, also with two creates in parallel at 49; cross-user PATCH / DELETE → 404 and unchanged; 401 everywhere.
- [ ] **Step 2:** `pnpm --filter @ai-chatbot/server test:e2e settings skills` → FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit `feat(skills): account instructions and skills API`.

### Task 2: System prompt and skill on a message

**Files:** Create `server/src/chat/system-prompt.ts` (+ spec), `server/test/chat-skills.e2e-spec.ts`. Modify `server/src/chat/{chat.service,chat-request.dto,chat.module}.ts`, `server/src/conversations/conversations.service.ts`, `shared/src/chat.ts`.

**Interfaces — Produces:**
```ts
export interface SystemPromptInput {
  accountInstructions?: string;
  project?: { instructions: string; documents: { name: string; content: string }[] }; // filled by group D
  skill?: { name: string; instructions: string };
}
export function buildSystemPrompt(input: SystemPromptInput): string | undefined;
```
`ChatRequestBody.skillId?: string` · user messages carry `metadata: { skillName: string }` when a skill was used.

- [ ] **Step 1: Failing tests** — nothing set → `undefined` and the model call has no system prompt; the four parts appear in spec §5 order, empty parts leave no heading; a skill turn's prompt has its instructions and the next plain turn's does not; instructions changed between turns apply at once; editing or deleting the skill, then regenerating, still uses the copy; unknown or foreign `skillId` → 400 `fields.skillId = SKILL_NOT_FOUND`, nothing stored; retry of a stored message keeps its copy; `skillInstructions` never appears in any response.
- [ ] **Step 2:** FAIL → **Step 3:** implement (check the installed `ai` types for the system prompt option of `streamText`) → **Step 4:** PASS → **Step 5:** Commit `feat(skills): apply instructions and one-message skills`.

### Task 3: Composer layout

**Files:** Modify `client/components/chat/{composer,chat-view,model-picker,message-list}.tsx`, `client/components/app/top-bar.tsx`, `client/messages/vi.json`, tests. Create `client/components/chat/composer-menu.tsx`.

**Interfaces — Produces:** `ComposerProps` gains `belowSlot: ReactNode` (replaces `pickerSlot`) and `menuItems: ComposerMenuItem[]` with `{ id: string; icon: LucideIcon; label: string; hint: string; disabled?: boolean; onSelect(): void }`. Group E adds its item and its second picker through these two props.

- [ ] **Step 1: Failing tests** — one bordered row: "+" (`aria-label="Thêm"`), textarea, send; no send button while empty, it appears with text; while answering the stop button is there even when empty; focus stays in the textarea when the button appears; exactly one model picker at every width, under the box, right-aligned; the top bar shows the title on phones; "Gửi bằng model khác" still opens the picker and resends; grows to 8 lines with both buttons at the bottom.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS, all existing chat tests pass → **Step 5:** Commit `feat(chat): composer with plus menu and model picker below`.

### Task 4: Slash menu and skill chip

**Files:** Create `client/lib/skills.ts` (+ test), `client/components/chat/{skill-menu,skill-chip}.tsx` (+ tests). Modify `client/components/chat/{composer,chat-view,user-message}.tsx`, `client/lib/chat-transport.ts`, `client/messages/vi.json`.

**Interfaces — Produces:** `useSkills()` (query key `['skills']`), `useSaveSkill()`, `useDeleteSkill()` · `onSend(text: string, skill: { id: string; name: string } | null)`.

- [ ] **Step 1: Failing tests** — `/` as the first character opens the listbox, typing filters by name, a space or no match closes it; ↑ ↓, Enter, Tab pick, Esc closes and keeps the text; IME Enter does nothing; picking replaces the typed `/abc` with a chip and keeps other text; Backspace at position 0 removes the chip; chip without text → no send button; "Dùng skill" opens the menu and keeps the draft; no skills yet → only "Tạo skill mới"; the bubble shows `/dich`, also after reload; `SKILL_NOT_FOUND` → toast, chip removed, text back in the box, skills refetched.
- [ ] **Step 2:** FAIL → **Step 3:** implement as a combobox (`aria-expanded`, `aria-controls`, `aria-activedescendant`) → **Step 4:** PASS → **Step 5:** Commit `feat(skills): call a skill with a slash`.

### Task 5: Settings page and account menu

**Files:** Create `client/app/(app)/settings/page.tsx`, `client/components/settings/{instructions-form,skill-list,skill-dialog}.tsx`, `client/components/app/account-menu.tsx`, `client/components/ui/{dialog,textarea}.tsx` (shadcn; if A merged first, reuse its `dialog.tsx`), tests. Modify `client/components/app/sidebar.tsx`, `client/messages/vi.json`. Remove `logout-button.tsx`, moving its behaviour and tests.

**Interfaces — Produces:** `<SkillDialog open skill? onOpenChange onSaved(skill) />`, also opened from the slash menu; after creating there the new skill becomes the chip.

- [ ] **Step 1: Failing tests** — the whole footer row is one button opening a menu upward with the email, "Cài đặt", divider, "Đăng xuất"; logout failure keeps the alert and the session (existing cases); `/settings?tab=skills` opens the Skill tab; instructions: counter "142 / 2.000", save disabled when unchanged or too long, success toast, failure keeps the text; unsaved changes ask before leaving by link, by back button and by closing the tab; skill dialog errors beside their fields; delete asks first; empty, loading and error states.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS → **Step 5:** Commit `feat(settings): instructions, skills and account menu`.

### Task 6: Join with group B

Only after A and B are merged and this branch is rebased.

- [ ] **Step 1: Failing tests** — editing a message that used a skill keeps the chip in the edit box and the copy on the new message, even when the skill was deleted; its searchable text stays the typed text.
- [ ] **Step 2:** FAIL → **Step 3:** `replaceFromMessage` carries `skillName` and `skillInstructions` over → **Step 4:** PASS → **Step 5:** Commit `feat(skills): keep the skill when a message is edited`.

### Task 7: Look, document, verify

- [ ] **Step 1:** Run server and client on this group's ports. With Playwright MCP at 375 / 768 / 1024 / 1440 check: composer empty / typing / 8 lines / answering, plus menu, slash menu by keyboard and touch, settings, account menu in the drawer, on-screen keyboard height on the phone. Compare with the mockup; fix divergences or list them in the PR body.
- [ ] **Step 2:** Docs in the same branch: `scope.md` FR-15…17 → `xong`, `glossary.md` (Skill, chỉ dẫn riêng), `architecture.md` (modules `settings`, `skills`), `nfr.md` PII table, `MASTER.md` (composer, account menu, slash menu, chip), README `## Features`. Add `docs/decisions/0008-skill-copied-onto-message.md` from `_template.md` and its row in `docs/decisions/README.md`; sync changed headers into `docs/README.md`. Deliberate shortcuts go to `backlog.md` §Nợ kỹ thuật.
- [ ] **Step 3:** `pnpm test && pnpm --filter @ai-chatbot/server test:e2e && pnpm lint && pnpm type-check && pnpm build`. Expected: all pass, no e2e suite skipped.
- [ ] **Step 4:** Commit `docs: wave 2 group C scope, decision and features`.
