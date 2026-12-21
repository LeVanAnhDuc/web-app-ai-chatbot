# Phần 2 · Chat + chọn model — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A logged-in user chats with Gemini and OpenRouter models, streamed, can switch model mid-conversation with full history, stop, regenerate, see provider errors with a way out, and reopen any conversation at `/c/<id>`.

**Architecture:** NestJS `ai` module (model catalog + provider factory + error mapping) and `chat` module (one `POST /api/chat` that loads history from DB, streams with AI SDK, persists on end) plus a part-2 slice of `conversations` (create-on-first-message, read one). Client `ChatView` wraps `useChat` with a transport that sends only the newest message.

**Tech Stack:** as part 1, plus `ai`, `@ai-sdk/google`, `@openrouter/ai-sdk-provider`, `@ai-sdk/react`, `react-markdown`, `remark-gfm`, a client-side highlighter (§7 of the spec leaves Shiki vs highlight.js to you).

**Spec:** `docs/specs/chat/design.md` (+ part 1 `docs/specs/auth/design.md`, `MASTER.md`, ADR-0002, ADR-0004). Mockup v5 screens 1–5 in the main checkout's `.superpowers/brainstorm/1292-1797844174/content/chat-screens-v5.html`.

**Prerequisite:** part 1 (`docs/specs/auth/plan.md`) merged into `main`. Work on branch `feat/chat` from fresh `origin/main` in `.worktrees/chat/`. Uses its `AccessGuard`, `CurrentUserId`, `ApiException`, `apiFetch`, `refreshOnce`, `getCurrentUser`, `AppShell`, `errorKey`, `vi.json`.

## Global Constraints

- Everything in part 1's Global Constraints still holds.
- Keys only in `server/`: `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY` (optional, unused yet). For local dev copy the first two from `../web-app-match-cv/server/.env` into `server/.env` **without printing them**; never commit `.env` (invariant #11).
- Context budget **24 000 characters for every model** (`contextChars: 24000`); drop oldest first, always keep the newest message; exclude `status: error` and empty messages.
- Title = first user message, whitespace collapsed, cut to 60 chars + "…".
- User message text 1–20 000 chars after trim. Conversation load returns at most the 500 newest messages.
- Timeouts: 30 s to first text, 120 s total → `PROVIDER_TIMEOUT`.
- Only `text` parts are streamed, stored and sent as context (`sendReasoning: false`).
- `Conversation.lastMessageAt` is set explicitly on every stored message — **no `@updatedAt`** on it.
- Tests never call a real provider: inject AI SDK's mock language model (from `ai/test`; class name per installed version) through the catalog's test override.

## Review Focus

1. **Vietnamese IME:** Enter pressed while composing (Telex/VNI/OS IME, `isComposing` or keyCode 229) must not send. Test in Task 7.
2. **Model remembered in `localStorage` no longer offered** (key removed / config changed) → falls back to default, no crash, no request with the dead id. Test in Task 5.
3. **Provider answers with HTML/`<script>`/`javascript:` link** → shown as text / inert link. Test in Task 7.
4. **Stale tab sends into a conversation deleted elsewhere** (`isNew:false`, id unknown) → 404, nothing created. Test in Task 4.
5. **Retry while still rate-limited** on a good answer → old answer survives in DB and on screen. Tests in Tasks 4 and 7.

---

### Task 1: Schema + shared codes

**Files:**
- Modify: `server/prisma/schema.prisma` (+ migration `conversations_messages`), `shared/src/errors.ts`, `shared/src/index.ts`
- Create: `shared/src/chat.ts`
- Test: `shared/src/chat.test.ts`, extend `client/lib/error-message.test.ts` (it already asserts every code has a `vi.json` key — add the strings)

**Interfaces — Produces:**
- Prisma `Conversation { id String @id @db.Uuid; userId → User onDelete Cascade; title String @db.VarChar(100); createdAt; lastMessageAt DateTime @db.Timestamptz(3); @@index([userId, lastMessageAt(sort: Desc), id]) }`
- Prisma `Message { id String @id; conversationId → Conversation onDelete Cascade; role MessageRole (user|assistant); parts Json; modelId String?; status MessageStatus (complete|stopped|error) @default(complete); errorCode String?; createdAt; seq BigInt @default(autoincrement()) @unique; @@index([conversationId, seq]) }`
- `ERROR_CODES` += `PROVIDER_RATE_LIMITED`, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`, `CHAT_DUPLICATE`, `CHAT_BUSY`; `FIELD_ERROR_CODES` += `MODEL_UNAVAILABLE`, `MESSAGE_EMPTY`, `MESSAGE_TOO_LONG`.
```ts
// shared/src/chat.ts
export type ProviderId = 'gemini' | 'openrouter' | 'groq';
export interface ModelInfo { id: string; provider: ProviderId; label: string; descriptionKey: string }
export interface AssistantMetadata { modelId: string; status: 'complete'|'stopped'|'error'; errorCode?: ErrorCode }
export interface ChatRequestBody { conversationId: string; isNew: boolean; modelId: string;
  trigger: 'submit-message' | 'regenerate-message'; message?: { id: string; role: 'user'; parts: { type: 'text'; text: string }[] } }
export const MESSAGE_MAX = 20_000, TITLE_MAX = 60, CONTEXT_CHARS_DEFAULT = 24_000, CONVERSATION_LOAD_LIMIT = 500;
export function makeTitle(firstMessage: string): string;
```
- [ ] **Step 1: Failing tests** — `makeTitle('  Giải   thích\nuseEffect ')==='Giải thích useEffect'`; 61-char input → 60 chars + `'…'`; a string whose 60th code unit falls inside a combined Vietnamese grapheme (`'ệ'` as `e`+U+0323+U+0302 decomposed) is not cut mid-grapheme (use `Intl.Segmenter` graphemes).
- [ ] **Step 2:** FAIL → **Step 3:** implement; add the codes + Vietnamese strings (titles/bodies from the spec §5.4 and mockup screen 4, e.g. `errors.PROVIDER_RATE_LIMITED.title` = "{provider} đã hết hạn mức miễn phí", body "Thử lại sau khoảng 1 phút, hoặc gửi lại bằng model khác."; `CHAT_BUSY` = "Cuộc chat này đang trả lời ở một tab khác."); run `prisma migrate dev --name conversations_messages`.
- [ ] **Step 4:** All suites PASS.
- [ ] **Step 5:** Commit `feat(chat): conversation and message schema with chat error codes` (body: FR-04, FR-09, design §5.1).

---

### Task 2: `ai` module — catalog, provider factory, error mapping, `GET /models`

**Files:**
- Create: `server/src/ai/models.config.ts`, `server/src/ai/model-catalog.service.ts`, `server/src/ai/provider-errors.ts`, `server/src/ai/ai.module.ts`, `server/src/ai/models.controller.ts`
- Modify: `server/src/config/env.ts` (+ optional `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`), `server/.env.example`
- Test: `server/src/ai/model-catalog.service.spec.ts`, `server/src/ai/provider-errors.spec.ts`, `server/test/models.e2e-spec.ts`

**Interfaces — Produces:**
```ts
export interface ModelConfig extends ModelInfo { providerModelId: string; contextChars: number }
export const MODELS: ModelConfig[]; // part 2: one Gemini (gemini-2.5-flash) + one OpenRouter ':free' model verified working when you build
export class ModelCatalog {
  available(): ModelInfo[];                         // only providers whose key is set, config order
  resolve(modelId: string): { config: ModelConfig; model: LanguageModel } | null; // null when unknown or key missing
  overrideForTests(models: Record<string, LanguageModel>): void; // test-only injection of mock models
}
export function mapProviderError(err: unknown): 'PROVIDER_RATE_LIMITED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_UNAVAILABLE';
  // 429 or quota/resource-exhausted status → RATE_LIMITED; AbortError carrying our timeout reason → TIMEOUT; else UNAVAILABLE
```
`GET /api/models` (AccessGuard) → `{ models: ModelInfo[] }`.
- [ ] **Step 1: Failing tests** — catalog with only `GEMINI_API_KEY` set → `available()` has only `provider:'gemini'`; no keys → `[]`; `resolve('nope')===null`; `resolve(openrouterId)===null` without its key. `mapProviderError`: AI SDK `APICallError` with `statusCode:429` → RATE_LIMITED; with 503 → UNAVAILABLE; `new TypeError('fetch failed')` → UNAVAILABLE; abort with timeout reason → TIMEOUT; the returned value never contains the original message. e2e: `/api/models` without cookie 401; with cookie → list, no field named `providerModelId` or anything key-like.
- [ ] **Step 2:** FAIL → **Step 3:** implement (`createGoogleGenerativeAI({ apiKey })`, `createOpenRouter({ apiKey })`) → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(chat): model catalog, provider factory and models endpoint` (body: FR-05, invariant #11).

---

### Task 3: Conversation store + context builder

**Files:**
- Create: `server/src/conversations/conversations.module.ts`, `server/src/conversations/conversations.service.ts`, `server/src/conversations/conversations.controller.ts`, `server/src/chat/context.ts`
- Test: `server/src/chat/context.spec.ts`, `server/src/conversations/conversations.service.int-spec.ts`, `server/test/conversations-read.e2e-spec.ts`

**Interfaces — Produces:**
```ts
export class ConversationsService {
  findOwned(userId: string, id: string): Promise<{ id: string; title: string; lastMessageAt: Date } | null>;
  createIfNew(userId: string, id: string, title: string): Promise<void>;          // INSERT; caller already checked absence
  load(userId: string, id: string): Promise<{ conversation; messages: UIMessage[] } | null>; // ≤500 newest by seq, returned ascending; assistant metadata {modelId,status,errorCode?}
  findMessage(id: string): Promise<{ conversationId: string; seq: bigint } | null>;
  hasAssistantAfter(conversationId: string, seq: bigint): Promise<boolean>;
  saveUserMessage(conversationId: string, msg: { id: string; text: string }): Promise<void>;   // also lastMessageAt = now
  saveAssistant(conversationId: string, msg: StoredAssistant): Promise<void>;                  // also lastMessageAt = now
  replaceLastAssistant(conversationId: string, oldId: string, msg: StoredAssistant): Promise<void>; // one transaction
  lastMessage(conversationId: string): Promise<{ id: string; role: 'user'|'assistant'; status: string } | null>;
}
export interface StoredAssistant { id: string; text: string; modelId: string; status: 'complete'|'stopped'|'error'; errorCode?: string }
// context.ts
export function buildContext(history: UIMessage[], budgetChars: number): UIMessage[];
  // drops status:error and empty messages; drops oldest until total text length ≤ budget; always keeps the last message
```
`GET /api/conversations/:id` (AccessGuard) → `load(...)` or `404 NOT_FOUND`.
- [ ] **Step 1: Failing tests** — `buildContext`: 3 messages of 10 000 chars, budget 24 000 → last two kept; one message of 30 000 → kept anyway; error / empty messages removed. Service: `load` of another user's conversation → `null`; 510 messages → 500 returned, the newest ones, ascending; `replaceLastAssistant` leaves exactly one assistant at the end; saving sets `lastMessageAt`. e2e: A's conversation read by B → 404 `NOT_FOUND`; unknown uuid → 404; malformed id → 404 (not 500).
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(chat): conversation store, read endpoint and context builder` (body: FR-08 groundwork, invariant #9).

---

### Task 4: `POST /api/chat`

**Files:**
- Create: `server/src/chat/chat.module.ts`, `server/src/chat/chat.controller.ts`, `server/src/chat/chat.service.ts`, `server/src/chat/chat-request.dto.ts`, `server/src/chat/conversation-lock.ts`
- Test: `server/src/chat/conversation-lock.spec.ts`, `server/test/chat.e2e-spec.ts`

**Interfaces — Consumes:** Tasks 1–3, `AccessGuard`, `CurrentUserId`. **Produces:**
```ts
export class ConversationLock { tryAcquire(id: string): boolean; release(id: string): void } // in-memory Set
// ChatController: @Post('chat') @UseGuards(AccessGuard) handle(@CurrentUserId() userId, @Body() body: ChatRequestDto, @Req() req, @Res() res): Promise<void>
```
Flow (design §5.3, in this order): validate (`modelId` via `catalog.resolve` else 400 `fields.modelId=MODEL_UNAVAILABLE`; message text → `MESSAGE_EMPTY` / `MESSAGE_TOO_LONG`) → ownership (`findOwned`; absent + `isNew` → `createIfNew(makeTitle)`; absent + `!isNew` → 404; other user → 404) → lock (`tryAcquire` else 409 `CHAT_BUSY`; release in `finally`) → submit: `findMessage(message.id)` exists + `hasAssistantAfter` → 409 `CHAT_DUPLICATE`; exists without → reuse; else `saveUserMessage` / regenerate: remember `lastMessage` if assistant → `load` → `buildContext` (excluding the assistant being regenerated) → `streamText({ model, messages: convertToModelMessages(ctx), abortSignal })` with an `AbortController` fired by: request `close` (reason `stopped`), 30 s first-text timer, 120 s total timer (reason `timeout`) → `pipeUIMessageStreamToResponse` with `sendReasoning:false`, server `generateMessageId`, `messageMetadata` start → `{ modelId }`, `onError` → `mapProviderError` code string → on end: persist per design (submit: `saveAssistant`; regenerate success: `replaceLastAssistant`; regenerate error: nothing; `close` before text: empty `stopped`; error before text on submit: empty `error` + `errorCode`); FK failure on a deleted conversation → catch, log info.
- [ ] **Step 1: Failing tests** (mock models via `overrideForTests`: `ok` streams "Xin chào" in 3 chunks, `slow` streams 50 chunks 20 ms apart, `rate` throws `APICallError` 429, `reason` emits a reasoning part then text, `echo` records the prompt it received):
  - new conversation (`isNew:true`) → stream contains "Xin chào"; DB: 1 user + 1 assistant `complete` with `modelId`; title from message; `lastMessageAt` set.
  - **`isNew:false` with unknown id → 404, no row created** (Review Focus 4). B posting into A's conversation → 404.
  - same `message.id` re-sent after an answer → 409 `CHAT_DUPLICATE`, still 1+1 rows. Two concurrent requests (`slow`) on one conversation → one gets 409 `CHAT_BUSY`.
  - `rate` on submit → stream error text `PROVIDER_RATE_LIMITED`; DB has an empty assistant `status error`, `errorCode PROVIDER_RATE_LIMITED`.
  - **regenerate with `rate` after an `ok` answer → old assistant row unchanged** (Review Focus 5); regenerate with `ok` → old row gone, new row present, still one assistant at the end.
  - abort the HTTP request mid-`slow` → assistant `status stopped`, its text is a non-empty prefix of the full 50-chunk text.
  - `reason` → no reasoning part in stream or DB.
  - **model A then model B in the same conversation → `echo`(B) prompt contains turn 1's user text and A's reply** (design §5.3 model switch); an `error` row is not in the prompt.
  - body with an extra forged `messages` array → ignored (prompt built from DB). No cookie → 401. Unknown `modelId` → 400 `MODEL_UNAVAILABLE`.
  - first-text timeout: a mock that never emits, with the timer shortened through config for tests → `PROVIDER_TIMEOUT`.
- [ ] **Step 2:** FAIL → **Step 3:** implement (check current AI SDK docs for the exact names: `pipeUIMessageStreamToResponse` / `toUIMessageStream` options, where `onEnd`/`onFinish` receives the partial message on abort) → **Step 4:** PASS.
- [ ] **Step 5:** Manual once with real keys: `curl` a chat to each provider → streamed text.
- [ ] **Step 6:** Commit `feat(chat): streaming chat endpoint with persistence, stop, regenerate and provider errors` (body: FR-04, FR-06, FR-07, NFR-REL-01, NFR-REL-02, ADR-0002).

---

### Task 5: Client — model list + picker

**Files:**
- Create: `client/lib/models.ts`, `client/lib/rate-limited-models.ts`, `client/components/chat/model-picker.tsx`, `client/components/chat/provider-dot.tsx`
- Test: `client/lib/models.test.ts`, `client/lib/rate-limited-models.test.ts`, `client/components/chat/model-picker.test.tsx`

**Interfaces — Produces:**
```ts
export function useModels(): { models: ModelInfo[]; status: 'loading'|'ready'|'error'; retry(): void };
export function useSelectedModel(models: ModelInfo[]): [ModelInfo | null, (id: string) => void]; // localStorage 'ai-chatbot:model'
export function markRateLimited(modelId: string, now?: number): void; export function isRateLimited(modelId: string, now?: number): boolean; // 60 s
export function ModelPicker(props: { models: ModelInfo[]; value: ModelInfo | null; onChange(id: string): void; open?: boolean; onOpenChange?(o: boolean): void }): JSX.Element;
export function ProviderDot(props: { provider: ProviderId }): JSX.Element; // uses --provider-<id> token
```
- [ ] **Step 1: Failing tests** — stored id present → selected; **stored id absent from `models` → first model, storage rewritten** (Review Focus 2); empty `models` → `null` and picker shows "Chưa có model nào khả dụng" disabled; `markRateLimited(id, 0)`: `isRateLimited(id, 59_999)` true, `60_000` false; picker groups by provider with a heading per provider, ✓ on the selected option, "Hết hạn mức" badge on rate-limited one, still selectable; keyboard: arrows move, Enter selects, Esc closes.
- [ ] **Step 2:** FAIL → **Step 3:** implement (shadcn `Popover` + `Command` or listbox; `MASTER.md` provider dots) → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(chat): model picker with remembered choice` (body: FR-05).

---

### Task 6: Client — chat routes, transport, ChatView seams

**Files:**
- Create: `client/lib/chat-transport.ts`, `client/components/chat/chat-view.tsx`, `client/lib/use-conversation-title.ts`, `client/app/(app)/c/[id]/page.tsx`, `client/app/(app)/c/[id]/not-found.tsx`, `client/lib/server-api.ts` (+ `getConversation(id)`)
- Modify: `client/app/(app)/page.tsx` (render `ChatView` new), `client/components/app/top-bar.tsx` (title + mobile picker slot)
- Test: `client/lib/chat-transport.test.ts`, `client/components/chat/chat-view.test.tsx`, `client/lib/use-conversation-title.test.ts`

**Interfaces — Produces:**
```ts
export function createChatTransport(opts: { conversationId: string; getModelId(): string; isNew(): boolean }): DefaultChatTransport<UIMessage>;
  // api `${NEXT_PUBLIC_API_URL}/chat`, credentials 'include', fetch wrapper: 401 → refreshOnce() → retry once;
  // prepareSendMessagesRequest → ChatRequestBody with only the last message (none for regenerate)
export function ChatView(props: { id: string; initialMessages: UIMessage[]; initialTitle: string | null; isNew: boolean;
  onConversationActivity?(e: { id: string; title: string; isNew: boolean }): void; onStreamEnd?(id: string): void }): JSX.Element;
export function useConversationTitle(id: string, initial: string | null): [string | null, (t: string) => void];
export function getConversation(id: string): Promise<{ conversation; messages: UIMessage[] } | null>; // server-side, null on 404
```
- `/`: `id = crypto.randomUUID()` per mount, `isNew` true until first send; first send → `history.replaceState(null, '', '/c/'+id)` + `onConversationActivity({id, title: makeTitle(text), isNew:true})`.
- `/c/[id]`: `getConversation` null → `notFound()` (page: "Cuộc chat này không còn" + button "Cuộc chat mới" → `/`). A 404 from `POST /chat` mid-session → same screen.
- [ ] **Step 1: Failing tests** — transport body for submit = `{conversationId, isNew:true, modelId, trigger:'submit-message', message:{id, role:'user', parts:[text]}}` and **contains no `messages` array**; regenerate body has no `message`; 401 → one refresh → retried. ChatView: first send calls `replaceState` with `/c/<id>` and `onConversationActivity` once with `isNew:true`; second send `isNew:false`; stream end calls `onStreamEnd(id)`. `useConversationTitle`: setter updates every subscriber of the same id.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(chat): chat routes, transport and ChatView` (body: FR-04, design §5.4).

---

### Task 7: Client — messages, composer, error panel, suggestions

**Files:**
- Create: `client/components/chat/message-list.tsx`, `client/components/chat/user-message.tsx`, `client/components/chat/assistant-message.tsx`, `client/components/chat/markdown.tsx`, `client/components/chat/code-block.tsx`, `client/components/chat/composer.tsx`, `client/components/chat/error-panel.tsx`, `client/components/chat/suggestions.tsx`, `client/components/chat/thinking-dots.tsx`, `client/lib/use-stick-to-bottom.ts`
- Test: `client/components/chat/composer.test.tsx`, `client/components/chat/markdown.test.tsx`, `client/components/chat/error-panel.test.tsx`, `client/components/chat/assistant-message.test.tsx`

**Interfaces:** `Composer({ onSend(text), onStop(), streaming, disabled, pickerSlot })` · `ErrorPanel({ code, provider, onRetry(), onSwitchModel() })` · `AssistantMessage({ message, provider, isLast, streaming, onRegenerate() })` · `Markdown({ text })` · `Suggestions({ onPick(text) })`.
- [ ] **Step 1: Failing tests**
  - Composer: Enter → `onSend('xin chào')` and clears; Shift+Enter → newline, no send; **Enter with `isComposing:true` and with `keyCode:229` → no send** (Review Focus 1); `'   '` → no send, button `disabled`; while `streaming` the button has label "Dừng" and calls `onStop`; textarea grows to 8 lines then scrolls (max-height style).
  - Markdown: **`<script>alert(1)</script>` renders as text, no `script` element; `[x](javascript:alert(1))` renders without a `javascript:` href; normal links have `target="_blank" rel="noopener noreferrer"`** (Review Focus 3); fenced ```ts block → `CodeBlock` with label `ts` and a "Sao chép" button writing the code to the clipboard.
  - ErrorPanel: each provider code renders its `vi.json` title with the provider label ("Gemini đã hết hạn mức miễn phí"); "Thử lại" → `onRetry`; "Gửi bằng model khác" → `onSwitchModel`; `role="alert"`.
  - AssistantMessage: rail has the provider class; meta shows "Gemini 2.5 Flash · Gemini"; regenerate button only when `isLast`; `status stopped` + empty → "Đã dừng" + regenerate; `status error` from DB metadata → `ErrorPanel` with its `errorCode`.
  - **ChatView-level (extend chat-view test): regenerate fails with `PROVIDER_RATE_LIMITED` → the previous answer is restored on screen and the error panel shows under it** (Review Focus 5); `markRateLimited` called for that model.
- [ ] **Step 2:** FAIL → **Step 3:** implement per `MASTER.md` (§Messages, §Composer, §Error panel, signature rail animation + reduced motion, thinking dots before first text) and mockup screens 1–5; 4 suggestions from `vi.json` (screen 2) send on click; stick-to-bottom with a "Xuống cuối" button when scrolled up. → **Step 4:** PASS; `pnpm -r test lint type-check` clean.
- [ ] **Step 5:** Commit `feat(chat): message rendering, composer, error panel and suggestions` (body: FR-04, FR-06, FR-07, FR-11).

---

### Task 8: Look at the running app, then docs

- [ ] **Step 1:** With real keys, Playwright MCP at 375 / 768 / 1024 / 1440: empty state + suggestions, a Gemini answer with code, switch to the OpenRouter model and ask a follow-up that needs the earlier context (answer must use it), stop mid-answer, regenerate, F5 on `/c/<id>` (same rails, same "Đã dừng"), model picker open, error panel (force with an invalid key in a scratch `.env` copy, restore after), `/c/<random uuid>` → not-found page. Compare with mockup screens 1–5; keyboard through composer and picker; reduced-motion once.
- [ ] **Step 2:** Fix divergences; any kept on purpose → state it in the conversation + push an updated screen to the visual companion; real decisions → ADR.
- [ ] **Step 3:** Docs: `server/.env.example` (3 key vars: đọc bởi / bắt buộc khi / lấy ở đâu — Google AI Studio, openrouter.ai/keys, console.groq.com/keys); `docs/01-product/glossary.md` rows Conversation (Cuộc chat) · Message (Tin nhắn) · Provider (Nhà cung cấp) · Model (Model) with banned synonyms (`Chat`/`Thread`/`Session` for Conversation); `scope.md` FR-04…07, FR-11 → `xong`; `architecture.md` header; README `## Features` bullet: "Streamed chat with Gemini and OpenRouter models, switchable mid-conversation, with stop, regenerate and clear provider errors."; `docs/README.md` status rows by hand.
- [ ] **Step 4:** Commit `docs: chat glossary, env and scope status for part 2`.
- [ ] **Step 5:** Whole-branch review → verification → PR `feat/chat` → `main`, merge. Part 3 starts from the fresh `main`.
