---
name: feature-flow
description: Use when building any user-facing feature in this project - the end-to-end loop from reading the scope docs, through brainstorming with a mockup approval gate, spec and plan documents, test cases before code when the project has a regression suite, worktree isolation, TDD build, looking at the running app, and verifying it by running the suite when there is one. Trigger on "them chuc nang", "them tinh nang", "lam man hinh", "new feature", "build X screen", or any request that adds or changes user-facing behaviour.
---

# Feature flow

One pass per feature. Read down; do not reorder. The gates are the point — every one
of them exists because skipping it costs more than it saves.

## 0. Read before the first question

- `docs/README.md` — the map and the ID conventions
- `docs/01-product/overview.md` §Non-Goals — **a feature that contradicts a Non-Goal
  is a scope conversation, not a design one.** Raise it before designing anything.
- `docs/02-requirements/nfr.md` — thresholds that apply to every feature, so they do
  not have to be rediscovered per feature
- `docs/03-design/invariants.md` — before touching any existing code

A file marked 🔴 in its header is **empty**. Do not reason from it; say it is empty
and ask, or fill it as part of this feature.

## 1. Brainstorm, with the mockup gate inside it

Run `superpowers:brainstorming`. Classify, clarify one question at a time, propose
2-3 approaches. Then, for any UI work, the mockup gate happens **inside** the design
presentation:

1. **ASCII wireframe in chat first.** Sketch the layout and wait for approval. This
   catches layout mistakes in 30 seconds instead of after a finished mockup.
2. **Then the visual companion** — the local browser tab that
   `superpowers:brainstorming` ships (`visual-companion.md` in that skill). It is the
   **only** mockup tool in this project: never the built-in `design` skill, never a
   claude.ai Artifact canvas. Start it with `--project-dir <project root>` so screens
   persist in `.superpowers/brainstorm/` (gitignored).
   - **Three widths per screen: mobile 375, tablet 768, desktop 1440.** Fewer is
     not finished. Show them side by side (`.split` / one `.mockup` per width), each
     mockup body fixed to its width.
   - **Design mobile 375 first;** let wider widths follow. Never design desktop and
     shrink it.
   - Every colour, type role and spacing value comes from `MASTER.md`. No new
     colours, no invented tokens. No `MASTER.md` yet → run `design-bootstrap` first.
   - Screens differ by screen, state and width — never one per colour variant.
   - Realistic sample data. Never "Lorem ipsum" or "Item 1".
3. **Give the full URL (with its `?key=`) and ask for review explicitly.** Do not
   just push the screen.
4. **Review loop until approved.** No iteration limit. Each revision is a new file
   (`layout-v2.html`, …) — never overwrite. Revising one width means re-checking the
   other two.
5. **Approval is explicit.** Not silence, not "looks nice", not partial feedback,
   not your own judgement that it is good enough. Ask again instead.

**One gate, not two.** The mockup approval and brainstorming's own approval gate are
the same gate. Present the mockup as the design; approving it is the approval
brainstorming waits for. Do not ask twice.

## 2. Write the feature documents

`docs/specs/<feature>/` — one folder per feature. **This overrides the superpowers
default paths:** `brainstorming` would write `docs/superpowers/specs/YYYY-MM-DD-…-design.md`
and `writing-plans` would write `docs/superpowers/plans/YYYY-MM-DD-….md`. Never create
anything under `docs/superpowers/`; both files go in the same feature folder.

| File | Written by | Holds |
| --- | --- | --- |
| `design.md` | brainstorming | the design. Opens with `Liên quan: FR-07 · NFR-PERF-01 · ADR-0004` |
| `plan.md` | `superpowers:writing-plans` | tasks **with checkboxes** |

Checkboxes in `plan.md` are the compaction defence: when context is compacted
mid-feature, the next read tells you it is task 7 of 12. Prose cannot do that.

Also update, in the same pass:

- `docs/02-requirements/scope.md` — assign the new `FR-xx`
- `docs/01-product/journeys.md` — add `US-xx` if the user flow is new
- any 🔴 file this feature just gave real content to

## 2b. Test cases, before any code — only if the project has a regression suite

Look in the project's `CLAUDE.md` files (root and `.claude/`) for a line
`Regression tests: <path> (/write-tests)`. None → skip this step. Present → from
`<path>`, run `/write-tests <module>` **phase A**: requirements, decisions and test cases
from the `design.md` just approved. The design is already the user's decision — ask only
what it leaves open for testing (limits, errors, permissions, states).

**Documents only:** no page objects, locators, e2e/API specs or endpoint clients here —
there is no UI, element, endpoint or response to look at yet. Those come in §5b.

⛔ The user approves the test cases before §3. They feed the plan: `writing-plans` turns
P0 cases into the acceptance checks of the tasks that implement them.

## 3. Plan, then isolate

`superpowers:writing-plans` → `docs/specs/<feature>/plan.md` (not its default
`docs/superpowers/plans/`). Then `superpowers:using-git-worktrees`.
**Never commit to `main`** — branch from the freshest `origin/main`.

## 4. Build

`superpowers:executing-plans` or `subagent-driven-development`. TDD per task.

During the build, three things get written **at the moment they happen**, not at the
end — a long session's context can be compacted before it ends, and the reasoning is
what is lost first:

| When | Where |
| --- | --- |
| A technical decision is settled | a new ADR in `docs/decisions/` |
| You take a deliberate shortcut | `docs/04-state/backlog.md` §Nợ kỹ thuật |
| You stop for the day | `docs/04-state/backlog.md` §Đang làm — what, which step, what blocks |

## 5. See it on the running app

### 5a. Look — always

Checks built code, never the mockup. Drive the real app with Playwright or
chrome-devtools MCP: screenshot at 375 / 768 / 1024 / 1440, and exercise hover,
focus, keyboard nav, and open/submit states. **A UI change you have not looked at is
not finished.**

If the implementation diverges from the approved mockup (technical limit, real data
longer than expected), say exactly where **in the conversation**, and push an updated
screen to the visual companion. A stale mockup is worse than no mockup. Nothing about
the mockup is committed (`.superpowers/` is gitignored) — if a layout choice matters
beyond this feature it belongs in `MASTER.md`;
if a divergence needed a real decision it belongs in an ADR.

### 5b. Verify by running tests — only if the project has a regression suite

Same `Regression tests:` line as §2b. None → skip. Present → `/write-tests <module>`
**phase B**, app still running, in this order: the planner observes the screens and
endpoints through Playwright MCP (selectors, messages, real requests) → page objects and
specs for the §2b test cases → **run** them → the healer fixes scripts, never
expectations, at most 3 rounds. A case still red is a bug of this feature: fix the code
and re-run — never `test.fail()` it; that is for bugs of features already shipped. The
whole suite is green before §6. That suite is the only home of e2e and API tests — do not
create others next to the code or as `docs/specs/<feature>/e2e.md`; unit tests stay next
to the code.

Looking in 5a is not verification: only a test run is evidence.

## 6. Finish

`requesting-code-review` → `verification-before-completion` →
`finishing-a-development-branch`. This skill adds nothing to those steps.

README `## Features` gets one short English bullet in the same branch as any `feat:`
that changes user-facing behaviour.

## Deliberate deviation from superpowers:brainstorming

That skill says the only skill invoked after brainstorming is writing-plans, "never
frontend-design". Held literally: `frontend-design` is not invoked *after*
brainstorming — it runs at bootstrap (see `design-bootstrap`), and the per-feature
mockup runs *inside* brainstorming as part of presenting the design. It belongs there
because the mockup decides the layout, the layout decides which files each task
touches, and `writing-plans` has to name those files per task. Planning before the
mockup is approved means planning twice.
