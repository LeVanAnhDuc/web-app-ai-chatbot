# Plugins, part 3: package skills and custom addresses - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** A user calls a ready-made skill of an installed app with `/notion:tom-tat`, and adds an app the marketplace does not have by pasting its MCP address.

**Architecture:** A package folder gains `skills/*.md`; such a skill takes the way every skill takes (copied into the message, ADR-0008). A custom app has no package, so one function turns a stored row into an `AppSource`: the package, or the same shape built from the row. Login, turns, approval and the pages then work on the source and never ask which of the two it is, except where the rules differ (origins, default rights, labels).

**Tech Stack:** as parts 1 and 2; no new dependency.

**Spec:** `docs/specs/plugins/design.md` (§3 to §9), ADR-0008, ADR-0017, ADR-0018, ADR-0019, ADR-0020.

## Global Constraints

- Skill of a package: called `/<package id>:<name>`; `name` matches `SKILL_NAME`, description at most 120 and instructions at most 4 000 characters, like any skill. A bad file stops the start of the server.
- A package skill works only while the user has the app installed and switched on. It is not offered while two models are compared.
- Custom app: `https` only, streamable HTTP only, at most 40 tools, every tool asks by default and counts as able to write. What the app says about itself is shown as its claim, never used as a right.
- An internal address and one that cannot be reached give the same code and the same sentence.
- The address of a custom app never reaches a log, an error or a response; responses carry its host only.
- Before the browser leaves for the login of a custom app, the user sees the domain and presses on.
- All constraints of part 2 on tokens, approval, retries and logs stay in force (`plan-2.md`).
- A user without apps: the request to the model, the stored parts and the timeouts stay exactly as they are.
- UI strings only in `client/src/locales/vi/`; tokens from `MASTER.md`; layers per ADR-0016; touch targets 44 px; status is never an icon alone. No new chat logic in `ChatView/index.tsx`.
- Tests never reach a real app or provider. Conventional Commits, English, never on `main`, husky not bypassed.

## Decisions this plan makes

- **Login or not is found out, not asked:** the server lists the tools without a token; `NEEDS_AUTH` starts a login. No column for it: an app that is `needs_auth` or has a credential is `oauth`, any other custom app `none`.
- **Origins of a custom login are pinned at its start.** While a login begins, discovery may use any public https origin. The origins it ended up with (the app, the auth server, its endpoints) are stored with the flow and then with the credential, and every later request (exchange, refresh, revoke) may go only there. An app that later names another auth server loses its login instead of sending the token there.
- **Name of a custom tool for the model:** `modelToolName('x' + first 8 hex digits of the app id, tool)`; the name the user typed is not used, as it can change nothing else.
- Tools whose name is not 1 to 128 visible ASCII characters are skipped: the name is what the user is asked about.
- `tools/list` is read to its end, at most 10 pages. More than 40 tools refuses the install; a refresh that finds more keeps the stored ones.
- The same address again gives the app that is there, as for packages (NFR-REL-02). Addresses are compared as `new URL(url).href`.
- User name and password or a fragment in the address are refused. A query is allowed.
- A package skill chosen before comparing is switched on is taken off the composer; the server refuses one in a comparison with `SKILL_NOT_FOUND`.

## Review Focus

1. The pasted address, or something it leads to (redirect, auth server, metadata), points into the server's network. Nothing is read and the answer does not tell it from a dead address. (Tasks 3, 4)
2. A custom app changes its auth server after the login. No token goes to the new one. (Task 4)
3. The app is switched off or uninstalled between picking the skill and sending. The user is told and keeps the text. (Tasks 1, 2)
4. A custom app adds, renames or redefines tools later. They ask; nothing the user allowed carries over. (Task 3)
5. The user pastes a web page, an SSE-only server, a server with a hundred tools, or an address with spaces around it. A sentence that says what is wrong, with the form still filled in. (Tasks 3, 5)

---

### Task 1: Package skills on the server

**Files:**
- Modify: `server/src/modules/plugins/package-loader.ts` + spec, `plugins.service.ts` + spec, `plugins.module.ts`, `server/src/modules/chat/chat.service.ts`, `dto/chat-request.dto.ts` + spec, the comparison's service, `shared/src/plugins.ts`, `shared/src/settings.ts`, `shared/src/chat.ts`
- Modify: `server/prisma/schema.prisma`; Create: migration `skill_name_64`
- Test: `server/test/chat/plugin-skills.e2e-spec.ts`

**Interfaces - Produces:**

```ts
// package-loader.ts
interface PluginPackage { /* as is */ skills: { name: string; description: string; instructions: string }[] }

// shared
interface PluginSkillInfo { id: string /* "notion:tom-tat" */; description: string }
// CatalogPlugin.skills and InstalledPlugin.skills: PluginSkillInfo[] (empty when the package is gone)
export const PLUGIN_SKILL_ID: RegExp; // ^[a-z][a-z0-9-]{0,19}:[a-z0-9-]{1,32}$

// plugins.service.ts
skillFor(userId: string, skillId: string): Promise<{ name: string; instructions: string } | null>;
// name is the full id; null when the package, the skill or an app that is switched on is missing
```

- [x] **Step 1: Failing loader tests:** a package without `skills/` has none; `tom-tat.md` with frontmatter `description:` and a body gives name, description, trimmed body; each of these throws naming package and file: no frontmatter, unknown key, empty body, 121-character description, 4 001-character body, file name outside `SKILL_NAME`, another extension. CRLF files read the same.
- [x] **Step 2: Failing e2e:** a message with `skillId: 'notes:tom-tat'` reaches the model with the instructions and is stored with `skillName` = the full id; not installed, switched off, unknown skill, another user's app -> `400` with `fields.skillId: 'SKILL_NOT_FOUND'` and nothing stored; a retry of the same message after uninstalling keeps its copy, as with own skills; in a comparison -> the same 400; a malformed id -> 400; the longest possible id (20 + 1 + 32) is stored.
- [x] **Step 3: Implement.** The migration only widens `Message.skillName` to `VarChar(64)`. `ChatService.skillFor` asks `PluginsService` when the id contains `:`. No model call and no query is added for a message without a package skill.
- [x] **Step 4: Unit, e2e of `test/chat` and `test/plugins`, type-check, lint. Commit** `feat(plugins): run the skills of a package`

### Task 2: Package skills in the client, and their content

**Files:**
- Create: `server/marketplace/notion/skills/tom-tat.md`, `tim-tai-lieu.md`; `linear/skills/tom-tat-cong-viec.md`, `tao-cong-viec.md`; `context7/skills/tra-tai-lieu.md`; `deepwiki/skills/hoi-repo.md`
- Modify: `client/src/hooks/useSkills.ts`, `components/Chat/components/SkillMenu`, `components/Chat/mains/Composer`, `SkillChip`, `components/Chat/hooks/useCompare.ts`, the plugin cards, `PluginDetail`, `CatalogPlugin`, `InstalledPlugins`, `locales/vi/plugins.json`, `skills.json` + tests

**Behaviour:**
- `slashQuery` also accepts `:`. The menu lists own skills first, then those of apps that are switched on; a package skill matches from the start of its id or of the part after `:`. An app list that fails to load shows own skills and the "Thử lại" row.
- Picking one puts the chip `/notion:tom-tat` in the composer. Sending with a skill that is gone behaves as for own skills today (text kept, chip off, message shown).
- Comparing: package skills are not in the menu, and one already picked is taken off when comparing is switched on.
- Pages as in mockup screens 1 to 4: cards read `{n} skill · cần đăng nhập` / `không cần đăng nhập` (without the skill part when there are none); a section "Skill trong gói" lists id and description on the app's page and before installing.
- Skill texts are Vietnamese, name tools by what they do and never by technical names, and say what to do when the app is not connected.

- [x] **Step 1: Failing tests** for each line above, plus keyboard use of a mixed menu and `aria-activedescendant`.
- [x] **Step 2: Implement; write the six skill files.**
- [x] **Step 3: Client suite, loader test over the real marketplace, type-check, lint, build. Commit** `feat(client): offer the skills of installed apps`

### Task 3: Custom apps on the server

**Files:**
- Create: `server/src/modules/plugins/app-source.ts` + spec, `custom-url.ts` + spec
- Modify: `installed-app.ts`, `plugins.service.ts`, `plugin-tools.service.ts`, `mcp-client.service.ts`, `dto/plugin.dto.ts`, `packages.service.ts` if needed, `shared/src/plugins.ts`, `shared/src/errors.ts` + specs
- Test: `server/test/plugins/custom-app.e2e-spec.ts`, `server/test/chat/custom-app.e2e-spec.ts`

**Interfaces - Produces:**

```ts
// app-source.ts: everything the module needs to know about an app, package or not
interface AppSource {
  /** Prefix of its tool names for the model. */
  prefix: string;
  /** What logs may call it: the package id, or 'custom'. */
  logName: string;
  name: string; description: string; about: string;
  url: string;
  auth: 'none' | 'oauth';
  /** null: found out and pinned when a login begins. */
  authOrigins: string[] | null;
  tools: (PluginToolInfo)[];
  skills: PluginPackage['skills'];
}
function sourceOf(row: { id; catalogId; name; url; status; tools; credential }, packages: PackagesService): AppSource | null; // null: package gone

// custom-url.ts
function parseCustomUrl(input: string): string | null; // trimmed, normalised href

// mcp-client.service.ts
interface ToolDefinition { /* as is */ readOnly?: true } // the app's own readOnlyHint

// shared
export const CUSTOM_TOOLS_MAX = 40;
interface PluginToolInfo { /* as is */ declaredReadOnly?: true }
// POST /plugins body: { catalogId } | { name, url }, exactly one of the two
// Error codes: PLUGIN_NOT_MCP 502, PLUGIN_AUTH_UNSUPPORTED 502, PLUGIN_TOOLS_LIMIT 400; field codes URL_INVALID, NAME_INVALID
```

- [x] **Step 1: Failing unit tests:** `parseCustomUrl` (http, user info, fragment, no host, over 2 000 characters -> null; spaces around it trimmed; query kept); `sourceOf` for a package, a package that is gone, a custom app with and without login; pages of `tools/list` joined, the 11th not asked for; names outside visible ASCII skipped; `readOnly` read from the annotations and part of nothing else.
- [x] **Step 2: Failing e2e, install:** ready app without login: 201, tools all `access: 'write'`, `rule: 'ask'`, label = name, `declaredReadOnly` where claimed; host but no address in any response; same address again -> 200 and the same row, also when sent twice at once; 41 tools -> `PLUGIN_TOOLS_LIMIT` and no row; a web page and an app without tools -> `PLUGIN_NOT_MCP`; closed port, unknown host, 127.0.0.1, 10.0.0.1, 169.254.169.254, `[::1]`, a name that resolves to an internal address, and a redirect to one -> all exactly the same response `PLUGIN_UNREACHABLE` (these run with the loopback door closed); both or neither body form -> 400; the limits of 20 apps and 10 requests a minute hold; the log has no address and no name.
- [x] **Step 3: Failing e2e, chat:** its tools are offered under the prefix; a call waits even when the app claims it only reads; approved it runs once with the exact arguments; `auto` chosen by the user runs, and asks again after the app changes the description or schema; tools added later ask; a refresh to 41 tools keeps the old ones; switched off in the conversation, disabled and uninstalled behave as for packages; the approval of a box made before uninstalling and adding the same address again is refused.
- [x] **Step 4: Implement.** Replace `PluginPackage` by `AppSource` in the signatures of `plugins.service`, `plugin-auth.service` and `plugin-tools.service`; a custom app that needs a login answers `PLUGIN_AUTH_UNSUPPORTED` until Task 4. Behaviour of packages does not change: their specs pass without edits beyond types.
- [x] **Step 5: Unit, full e2e, type-check, lint. Commit** `feat(plugins): add an app by its MCP address`

### Task 4: Login of a custom app

**Files:**
- Modify: `oauth-provider.ts`, `plugin-auth.service.ts` + specs, `installed-app.ts` (`claimApp` for a custom app), `server/test/utils/fake-auth-server.ts`
- Test: `server/test/plugins/custom-login.e2e-spec.ts`

**Interfaces - Produces:** `PendingLogin` and `AppLogin` gain `origins?: string[]`, set for custom apps only; `PluginAuthService` uses `source.authOrigins ?? stored origins`.

- [x] **Step 1: Failing e2e:** add -> `needs_auth` row and an `authorizationUrl`; callback -> `ready` with tools; more than 40 tools after the login -> failed, still `needs_auth`; discovery that names an internal auth server or endpoint, or a plain http one -> the same `PLUGIN_UNREACHABLE` as a dead address, and nothing requested there; an app without OAuth metadata, without registration, or without S256 -> `PLUGIN_AUTH_UNSUPPORTED`, no row; after the login the app names another auth server: refresh and revoke send nothing there and the app becomes `needs_auth`; a credential stored by part 2 (no `origins`) still works for its package; an app added without a login that later answers 401 becomes `needs_auth` and can be connected; disconnect and uninstall revoke at the pinned server only.
- [x] **Step 2: Implement; Step 3: unit, full e2e, type-check, lint. Commit** `feat(plugins): log in to a custom app`

### Task 5: Custom apps in the client

**Files:**
- Create: `client/src/components/AddPluginDialog`, `client/src/components/LoginNotice`
- Modify: `views/Plugins`, `views/PluginDetail`, `components/ReconnectPluginButton`, `hooks/usePlugins.ts`, `requests/plugins.ts`, `components/Chat/components/ApprovalBox`, `ToolStep`, `locales/vi/plugins.json`, `errors.json` + tests

**Behaviour (mockup screen 5):**
- Button "Thêm bằng địa chỉ" beside the page title (under it below 700 px). Dialog: "Tên", "Địa chỉ MCP", hint "Phải bắt đầu bằng https://. Không dùng được loại chạy bằng lệnh trên máy.", and the notice "Ứng dụng này chưa được kiểm duyệt" with "Chỉ thêm địa chỉ bạn tin tưởng. Nội dung nó trả về có thể tìm cách lừa AI, nên mọi công cụ của nó đều hỏi bạn trước khi chạy."
- While it connects the form is locked and says so; an error keeps what was typed; field errors sit at their field, others above the buttons. Success without a login goes to the app's page.
- With a login the dialog turns into its second step: "Bạn sẽ đăng nhập tại {domain}" (host of the authorization address, as `URL.host` gives it), the sentence that this address is not checked by us, "Tiếp tục" and "Để sau". "Kết nối lại" of a custom app, on its page and in the list, shows the same step first; packages go straight on as today.
- List and page mark it "Tự thêm". A tool reads its original name and "Ứng dụng khai là chỉ đọc" or "Có thể thay đổi dữ liệu". No skill section. The approval box says "{app} muốn chạy {tool}" and marks the app "Tự thêm".
- Error sentences for `PLUGIN_UNREACHABLE`, `PLUGIN_NOT_MCP`, `PLUGIN_AUTH_UNSUPPORTED`, `PLUGIN_TOOLS_LIMIT`, `URL_INVALID`, each with what the user can do.

- [x] **Step 1: Failing tests** for each line, plus: Enter submits once, Escape and focus return, the address never in the page's URL or in a toast.
- [x] **Step 2: Implement; Step 3: client suite, lint, type-check, build. Commit** `feat(client): add an app by its address`

### Task 6: Documents

- [x] `scope.md` FR-30, FR-32 (and FR-31 if its text changes), `journeys.md` US-08, `glossary.md`, `architecture.md`, `invariants.md` (origins of a custom login are pinned; a claim of an app is never a right; one answer for internal and unreachable), `design.md` where the build differs, ADR-0021 "custom apps: source, pinned origins", `backlog.md` (remove the first-page row, part 3 done; new debt), `docs/README.md` rows, `README.md` features. **Commit** `docs(plugins): record skills and custom apps`

### Before merging (controller)

- [x] Every page and state in the browser at 375, 768, 1024 and 1440, against the fake app and auth server
- [x] Full checks, final review, one fix wave
- [x] Really tried: Context7 and DeepWiki skills with both models; DeepWiki added by its address
- [ ] Notion and Linear skills, with the user's login from part 2
