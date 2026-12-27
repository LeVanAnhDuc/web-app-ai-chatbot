# Design System Master File — AI Chatbot

> **LOGIC:** When building a specific page, first check `design-system/ai-chatbot/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file. If not, follow the rules below.
>
> Produced once by `design-bootstrap` on 2026-12-21. Constraints (a11y, anti-patterns,
> checklist) come from `ui-ux-pro-max`; palette, type and signature element are final
> choices that overrode its catalog picks — see ADR-0001. Never regenerate this file.

**Product:** AI Chatbot — multi-provider chat (Gemini, Groq, OpenRouter, Cloudflare, Vaaya free models), history per account.
**Style:** AI-Native UI — minimal chrome, content first, streaming text. Light and dark.

---

## Principles

1. **The conversation is the page.** Chrome (sidebar, header, composer) is quiet neutral grey;
   the only saturated colour on screen is the provider rail and the one primary action.
2. **Provider is information, never decoration.** Every assistant reply shows which model
   wrote it (see Signature element). Switching provider mid-chat stays visible in the transcript.
3. **Borders over shadows.** Surfaces separate with 1px borders. Shadow only on things that
   float above the page: the composer and popovers/menus/drawer.
4. **Left-aligned reading.** Assistant text is left-aligned, max 72ch. User messages sit
   right-aligned in a tinted bubble. Nothing is centred except the empty-state greeting.

## Color Palette (light)

| Role | Hex | CSS Variable | Contrast note |
|------|-----|--------------|---------------|
| Background (app, sidebar) | `#F5F6F8` | `--color-background` | |
| Surface (chat pane, cards, composer) | `#FFFFFF` | `--color-surface` | |
| Foreground (body text) | `#1B1F27` | `--color-foreground` | 16.5:1 on surface · 15.3:1 on background |
| Muted foreground | `#5B6170` | `--color-muted-foreground` | 6.2:1 on surface · 5.7:1 on background |
| Border (decorative dividers) | `#E1E4EA` | `--color-border` | decorative only |
| Input border (control boundary) | `#8A90A0` | `--color-input-border` | 3.2:1 on surface (WCAG 1.4.11) |
| Primary — pine | `#24684F` | `--color-primary` | white on it 6.6:1 |
| On primary | `#FFFFFF` | `--color-on-primary` | |
| Primary tint (user bubble, selected chat) | `#E6F0EC` | `--color-primary-tint` | foreground on it 14.2:1 |
| Destructive | `#B42318` | `--color-destructive` | white on it 6.6:1 |
| Destructive tint (error panel) | `#FDF1EF` | `--color-destructive-tint` | destructive text on it 6.0:1 |
| Ring (focus) | `#24684F` | `--color-ring` | 2px ring + 2px offset |
| Scrollbar thumb (sidebar, dialog lists) | `#C5CAD4` | `--color-scrollbar` | decorative; hover uses Input border |
| Overlay (drawer, dialog scrim) | `rgba(27,31,39,0.45)` | `--color-overlay` | |

### Provider colours (categorical — the signature element)

| Provider | Hex | CSS Variable | White text on it |
|----------|-----|--------------|------------------|
| Gemini | `#2F62C9` | `--provider-gemini` | 5.7:1 |
| Groq | `#B4480F` | `--provider-groq` | 5.4:1 |
| OpenRouter | `#7343B8` | `--provider-openrouter` | 6.5:1 |
| Cloudflare | `#A62B6B` | `--provider-cloudflare` | 6.6:1 |
| Vaaya | `#0B7285` | `--provider-vaaya` | 5.6:1 |

These are this app's own colours, not the providers' brand colours. Never use a provider
logo. A new provider gets a new hue that passes 4.5:1 with white and is distinguishable from
the others — and the name always appears next to the colour (colour is never the only signal).

## Color Palette (dark)

Same roles, own values: `light-dark(light, dark)` in `globals.css` (ADR-0028). Text is at least 4.5:1 on background, surface and both tints (foreground 10:1, muted 5.1:1, primary 5.8:1, destructive 4.9:1); the input border 3.8:1 on surface. On a filled button the text is dark. Provider colours were picked for the dark surface. Gemini and OpenRouter stay close for colour-blind readers (ΔE 5.6; 2.8 in light), so a colour always comes with the model's name. A page an AI wrote is always shown on white.

| Token | Light | Dark |
| --- | --- | --- |
| `--color-background` | `#F5F6F8` | `#14171C` |
| `--color-surface` | `#FFFFFF` | `#1C2027` |
| `--color-foreground` | `#1B1F27` | `#E6E8EC` |
| `--color-muted-foreground` | `#5B6170` | `#A0A7B4` |
| `--color-border` | `#E1E4EA` | `#2D323C` |
| `--color-input-border` | `#8A90A0` | `#737B8B` |
| `--color-primary` | `#24684F` | `#74C2A3` |
| `--color-primary-hover` | `#1D5640` | `#8DD0B5` |
| `--color-on-primary` | `#FFFFFF` | `#0E1F18` |
| `--color-primary-tint` | `#E6F0EC` | `#213A31` |
| `--color-destructive` | `#B42318` | `#F2867A` |
| `--color-destructive-tint` | `#FDF1EF` | `#3A211F` |
| `--color-ring` | `#24684F` | `#74C2A3` |
| `--color-overlay` | `rgba(27, 31, 39, 0.45)` | `rgba(0, 0, 0, 0.6)` |
| `--color-ghost-hover` | `#EBEDF1` | `#262B34` |
| `--color-scrollbar` | `#C5CAD4` | `#3C4350` |
| `--color-provider-gemini` | `#2F62C9` | `#4C83EA` |
| `--color-provider-groq` | `#B4480F` | `#D9702F` |
| `--color-provider-openrouter` | `#7343B8` | `#B58AF0` |
| `--color-provider-cloudflare` | `#A62B6B` | `#C94A86` |
| `--color-provider-vaaya` | `#0B7285` | `#39ADBF` |

## Typography

| Role | Family | Why |
|------|--------|-----|
| UI + prose (all headings, body, labels) | **Be Vietnam Pro** 400 / 500 / 600 | Designed for Vietnamese diacritics — the UI is Vietnamese, and stacked marks (ấ, ổ, ự) render cleanly at 14–16px |
| Code blocks + inline code | **JetBrains Mono** 400 / 600 | Only for code the model returns. Never for UI labels or metadata |

```css
@import url('https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600&family=JetBrains+Mono:wght@400;600&display=swap');
```

Scale (1.25, base 16):

| Token | Size / line-height | Use |
|-------|--------------------|-----|
| `--text-xs` | 12 / 16 | timestamps, model name under a reply |
| `--text-sm` | 14 / 20 | sidebar items, buttons, form labels |
| `--text-base` | 16 / 26 | message text, inputs (16px prevents iOS zoom) |
| `--text-lg` | 20 / 28 | dialog titles, auth form title |
| `--text-xl` | 28 / 36 | empty-state greeting only |

Sentence case everywhere. No all-caps labels. Weight 600 is the heaviest used.

## Spacing

| Token | Value | Usage |
|-------|-------|-------|
| `--space-xs` | 4px | icon-to-text |
| `--space-sm` | 8px | inside sidebar rows, between chips |
| `--space-md` | 16px | message padding, gutters on mobile |
| `--space-lg` | 24px | between messages, gutters on tablet+ |
| `--space-xl` | 32px | chat column top/bottom padding |
| `--space-2xl` | 48px | empty-state vertical rhythm |

Layout: sidebar 272px fixed on ≥1024px, drawer below. Chat column max-width 760px, centred in the pane, text inside it left-aligned. Two answers waiting for a pick may take 960px.

## Radius (by hierarchy, not one value)

| Token | Value | Use |
|-------|-------|-----|
| `--radius-sm` | 8px | sidebar rows, menu items, chips |
| `--radius-md` | 12px | buttons, inputs, code blocks |
| `--radius-lg` | 18px | user message bubble |
| `--radius-xl` | 24px | composer |

## Elevation

| Token | Value | Use |
|-------|-------|-----|
| `--shadow-float` | `0 2px 12px rgba(27,31,39,0.08)` | composer |
| `--shadow-pop` | `0 8px 28px rgba(27,31,39,0.16)` | menus, model picker, mobile drawer, dialogs |

Nothing else has a shadow.

---

## Signature element — the provider rail

Every assistant reply has a 3px vertical rule on its left in the provider colour, running the
full height of the reply, with the model name under the reply in `--text-xs` muted text
(`Gemini 2.5 Flash`). The model picker under the composer shows the same colour as a 10px dot
before the model name. While a reply streams, the rail draws downward with the text; under
`prefers-reduced-motion` it is simply present.

This is the one bold thing. Everything around it stays neutral.

## Component Specs

### Buttons
- **Primary** (send, sign in): `--color-primary` bg, `--color-on-primary` text, `--radius-md`, 44px min height. Hover: `--color-primary-hover`. Disabled: 40% opacity, `cursor: not-allowed`.
- **Ghost** (new chat, retry, copy, regenerate): transparent, foreground text, hover bg `#EBEDF1`.
- **Icon button**: 40×40 visual, 44×44 hit area. Always has `aria-label`.
- Send ↔ stop: same button, same position; while streaming it shows a square stop icon and label "Dừng".

### Composer
White surface, `--radius-xl`, `--shadow-float`, 1px `--color-input-border`. One row, 58px min height, 6px padding: a round 44px "+" button, the textarea, the action button — both buttons stay at the bottom while the textarea grows to 8 lines, then it scrolls.
- **Action button:** only there when there is text to send, or while a reply streams (then it is stop, even with an empty box).
- **"+" menu:** opens upward, 280px, items are icon + label + a small muted hint. Holds everything that is about the next message and is not text. "Ứng dụng" opens a second step inside the same menu: a back row with the title, one switch per app, then "Thêm ứng dụng"; a switch does not close it.
- **Model picker:** exactly one (two while comparing, see below), below the box, right-aligned, at every width. The top bar holds the conversation title; below 1024px also a 44px new-chat icon button at its right end.

- **Locked:** while two answers run or wait for a pick the box is read-only and its placeholder says "Chọn một câu trả lời để chat tiếp"; "+" is disabled. The draft is hidden, not lost.

### Compare
- **Pickers:** below the box, model A, "và", model B, a 44px ✕ ("Tắt so sánh"). Where the row is narrower than 480px (phones, and beside the settings of a project page) no "và" and no chevron, `--text-xs`, 1px border, names cut with an ellipsis; still 44px tall. Taking the other picker's model swaps the two.
- **Two answers:** two equal columns from 700px with a 24px gap, stacked below that. Each has its own provider rail. At the bottom of the column, at the same height in both: model name (`--text-xs` muted), copy, then the ghost button "Chọn câu này" with a check icon. Disabled until both have ended; absent on a side that failed. A failed side shows the error panel without buttons.
- **After the pick:** the answer is a normal reply at normal width. Under it a 44px muted text button with a chevron, "Xem câu của <model>" / "Ẩn câu của <model>", opens the other one below. The picked answer does not move on screen when the other collapses.
- **No answer:** "Đã dừng" or "Chưa có câu trả lời" in muted `--text-sm` with ghost "Thử lại".

### Slash menu and skill chip
Typing `/` first opens a list above the composer: full width on phones, 400px from 700px, `--radius-md`, `--shadow-pop`. Rows 44px min: `/name` in 600, description in `--text-xs` muted; the active row is `--color-primary-tint`. Own skills come first, then those of apps (`/notion:tom-tat`). "Tạo skill mới" is always last, after a divider; a list that failed to load puts "Thử lại" before it. The focus never leaves the textarea.
The chosen skill is a chip inside the box: beside the text from 640px, on its own line above it below that, left-aligned with it. Look: `--color-primary-tint` bg, `--color-primary` text 14/600, `--radius-sm`. The same chip, on white, opens the bubble of a message that used one.

### Messages
- User: right-aligned, `--color-primary-tint` bubble, `--radius-lg`, max 80% width. Under it, right-aligned: copy and edit icon buttons (44px, muted), shown on hover or focus and always shown where there is no hover (touch); shown with opacity, so nothing moves. Edit is disabled while a reply is running.
- Editing a user message: the bubble gives way to a full-width box — surface background, 1px `--color-input-border`, `--radius-lg`, focus ring, at least 2 lines, grows to 8. A message that used a skill shows its chip above the text; pressing it, or Backspace at the start of the text, drops the skill. Below the text: "N tin phía sau sẽ bị xoá và hỏi lại." (muted, `--text-sm`; absent when N is 0), and when one of them changed something in an app, "Việc đã làm ở ứng dụng khác không được hoàn tác.", ghost "Huỷ", primary "Gửi lại". Messages after it go to 40% opacity meanwhile.
- Older messages: a 44px line above the first message, always reserved while older ones exist — 16px spinner + "Đang tải tin cũ hơn…", or "Không tải được tin cũ hơn" + ghost "Thử lại".
- A message opened from a search result: 2px `--color-primary` outline, 4px offset, for 2 seconds; fades at the end, no fade under `prefers-reduced-motion`. The view jumps there, it does not glide.
- Assistant: no bubble, full column width, provider rail on the left, actions (copy, regenerate) under the reply in muted icon buttons.
- Code block: `#F5F6F8` bg, `--radius-md`, JetBrains Mono 14/22, header row with language + copy button.

### App tile, card and tool step
- **Tile:** 40px square, `--radius-sm`, 1px border, `--color-background`, the first letter of the app in 600. No logos.
- **Card** (marketplace): white, 1px border, `--radius-md`; tile, name 16/600, one `--text-xs` muted line, description, then ghost "Chi tiết" at the left and "Cài" or "Đã cài" with a check at the right. Two columns where the list is wide enough, one on phones.
- **Installed row:** tile, name, state in words ("Đang bật" / "Đang tắt", after "Đã kết nối · " for an app with a login), the number of its skills, switch, chevron. The whole row is the link; the switch sits above it. An app that lost its connection says "Mất kết nối" in `--color-destructive` and has ghost "Kết nối lại" in place of the switch.
- **Add by address** (`/plugins`): the outline button "Thêm bằng địa chỉ" by the title opens a dialog with name, MCP address, a destructive-tint warning that the app is not reviewed, ghost "Huỷ" and primary "Kiểm tra và thêm". Locked while it connects.
- **Login notice** (app added by address only): before the browser leaves, "Bạn sẽ đăng nhập tại <domain>", one line, ghost "Để sau", primary "Tiếp tục". A second step of the add dialog; a dialog of its own on reconnect.
- **"Tự thêm"**: a neutral tag on the installed row, the app's page and the approval box of an app added by address. Its approval box says "<app> muốn chạy <tool>"; a claimed read-only tool reads "Ứng dụng khai là chỉ đọc".
- **Skills** (page of an app, installed or not): "Skill trong gói", one white bordered list, `/notion:tom-tat` in 500 over its description in `--text-xs` muted.
- **Connection** (page of an app with a login): one white bordered row, "Đã kết nối" with the date, or "Mất kết nối", and its one ghost action at the right.
- **Right of a tool:** the tool's name, what it can do in `--text-xs` muted, and a 132px native select, 44px tall ("Tự chạy", "Hỏi trước", "Chặn").
- **Tool step** (in an answer, where it happened): a 44px muted row that is a button, with the app, what it does and its state in words; it opens to what was sent and what came back. Never the app's raw error.
- **Step states** (Lucide icon + words): running (spinner, still under `prefers-reduced-motion`) "đang chạy" · waiting (clock) "đang chờ bạn" · done (check, no word) · allowed (check) "bạn đã cho phép" · failed (circle alert) "không chạy được" · denied (circle x) "bạn đã từ chối" · blocked (ban) "đang bị chặn" · unknown (circle help) "Không rõ đã chạy xong chưa". A call the app was never sent (waiting, denied, blocked) says "Không gửi tới ứng dụng" over its data.
- **Approval box** (in the answer, in place of the step that waits): 1px `--color-input-border`, `--radius-md`, 16px padding, max 560px, `--text-sm`. A 28px tile and "<app> muốn <việc>" in 500; the arguments as name (muted) and value in two columns, plain text, a value cut at 300 characters; ghost "Xem toàn bộ dữ liệu sẽ gửi" with a chevron opens the exact data, which scrolls inside. Invisible and direction-changing characters are written out as `\uXXXX`. Ghost "Từ chối" then primary "Cho phép" at the right; neither takes the focus by itself. With several boxes the chosen button has a check and the box says the choice in words until all have one. While one waits, a muted `--text-xs` line above the composer says that a new message declines it, and a screen reader is told what waits.
- **Lost connection** (in the answer, once per app): `--color-destructive-tint`, 1px `--color-destructive` left border, warning triangle, "<app> đã mất kết nối", one line, ghost "Kết nối lại" that opens the app's page in a new tab.

### Page preview

- Row of 44px icon radios under the tabs: fit, phone, tablet, desktop, custom; the chosen one is `--color-primary` on `--color-primary-tint`. Size and scale beside it in `--text-xs`.
- A chosen size is a white sheet with a 1px ring and the float shadow, centred on `--color-background`, shrunk to be seen whole, never enlarged. Custom adds a 24px grip on the right edge.
- Code tab: the same mono text read-only or in a text area; a 56px bar below holds "Sửa code", or the state, "Huỷ" and the primary save.

### Voice

- Microphone: a 44px ghost icon left of send. While it listens the bar takes the place of the text, "+" and the globe: a 10px `--color-destructive` dot that grows with the voice, "Đang nghe", the time in muted tabular digits, ghost X, primary check. While it writes: a spinner and the X.
- On a phone, text longer than a word or two gets a row of its own above the buttons.
- Read aloud: the speaker icon between copy and regenerate; a spinner until the first sound, then a filled `--color-primary` square.

### Sharing

- "Chia sẻ" sits at the right end of the top bar: icon and word from 700px, the icon alone below; in the page panel always the icon. It opens a dialog: what the link shows, the address beside a primary "Sao chép", the switch for files, "Tắt link" in destructive text at the left.
- `/s/:token` has no sidebar: a 56px bar with the brand, the title and a "Chỉ xem" tag, one line of `text-xs` muted text that says where it comes from, then the same bubbles, rail and page panel as in the app, without actions.

### File viewer

- Dialog up to 1100px wide and 92% high: name, download, close in one row of 44px icons. PDF adds two tabs like the page preview's; pages are white sheets at most 860px wide on `--color-background`, 12px apart.
- Word: the file's own white pages, made smaller to fit, never larger. Excel: rows 28px high, column letters and row numbers stay in view on `--color-surface`; numbers right-aligned and never cut, long text runs over the empty cells after it; sheets are 44px buttons in one row that scrolls sideways.
- Versions: a 44px native select at the left of the row above the tabs; at its right "Sửa" (outline) on the newest, "Dùng lại bản này" on the others, then download.
- Editing: "Huỷ" and the primary "Lưu" in that row, then one row of 44px ghost tools with 1px dividers that scrolls sideways. Word is a plain text page at most 860px wide in the app's own colours, not a white sheet: it shows structure, not layout. Excel has the cell's name and a 44px field above the grid; the chosen cell has a 2px `--color-primary` ring.
- File card in an answer: 1px border, `--radius-md`, max 420px, a 44px `--color-primary-tint` tile, name, "Word · Bản 2"; what could not be kept under it in `--text-xs` muted.
- A file in a message is a button around the same chip or picture; hover fills the chip with `--color-accent`.
- File list: 64px rows with a line between them, the chat's name beside from 700px on, only its icon below that. Storage is the 4px bar of the usage view, `--color-destructive` from 90%.

### Error panel (inline, under the failed reply)
`--color-destructive-tint` bg, 1px `--color-destructive` left border, destructive text for the title, foreground for the body, ghost "Thử lại" button. States what happened and what to do — no apology.

### Inputs (auth forms)
16px text, 44px height, 1px `--color-input-border`, `--radius-md`. Focus: 2px `--color-ring` outline, 2px offset. Label above, always visible; error text below in destructive, linked with `aria-describedby`.

### Sidebar
`--color-background`. Rows `--radius-sm`, 44px tall (touch target, NFR-A11Y-03); selected row `--color-primary-tint`. Groups by date ("Hôm nay", "7 ngày trước", "Cũ hơn") in `--text-xs` muted, sentence case.
"Cuộc chat mới" is a row, not a button: no background, no border; hover and selected (on an empty new chat) use the same states as history rows.
"Tìm kiếm" is the row under it, same style; it opens the search dialog and is never selected.
"Project" (folder icon) is the row under that, same style; selected on the project pages and in every chat of a project.
"Ứng dụng" (grid icon) is the row under that, same style; selected on every `/plugins` page.

### Scrollbar
Lists in the sidebar, drawer and dialogs use the class `scrollbar-edge`: 6px, `--color-scrollbar` thumb, no track, at the very edge of the container. The list has 8px left padding and 2px right padding, so rows keep equal 8px gutters and the scrollbar never covers one. Do not use Tailwind's `scrollbar-thin` for this: it sets `scrollbar-width`, which makes Chrome ignore the 6px rules.

### Search dialog
720×560 centred from 700px, `--radius-lg`, `--shadow-pop`; full screen below. Header row: search icon, 16px input without a box (the row's bottom border turns primary while it has focus), close button. Rows: 44px or taller, `--radius-sm`, message icon (folder for a project), title 14/20 medium on one line, excerpt 14/20 muted on at most two lines, date in `--text-xs` (a project shows its number of chats instead). A conversation of a project shows the project name beside its title: `--text-xs` muted, at most 40% of the width; the title truncates first. Matching letters are weight 600 in foreground colour, no background. Active row `--color-primary-tint`. Group headings as in the sidebar. Keyboard hints in the footer from 700px.

### Menus (row ⋯ menu, chat options)
Placement: opens **directly below** its ⋯ trigger, left edge aligned with the trigger, extending right — past the sidebar's edge and above the chat pane (rendered in a portal so no container clips it). Only when the space right of the trigger is narrower than the menu does it align its right edge with the trigger and extend left (still below). Every item is icon + text, 44px tall. Neutral items: muted icon, foreground text. Destructive item: icon **and** text in `--color-destructive`, hover `--color-destructive-tint`, separated from neutral items by a divider. Destructive actions always open a confirm dialog.

### Account menu
The sidebar footer is one 52px row (avatar with two initials, email, up-down chevron) that opens a menu upward over its own width: email in `--text-xs` muted, "Cài đặt", divider, "Đăng xuất". Failure to log out shows a destructive-tint note above the row.

### Console (admin and settings)
- Own shell: a 272px sidebar, as wide as the one of the chat, in `--color-background` with "Về trang chat" (arrow left) first, the area's name in `--text-lg` 600, its sections as 44px sidebar rows with an icon, the account menu at the bottom. Below 1024px the sidebar is a drawer; the top bar has the menu button, `Quản trị / Tổng quan` and the way back at the right.
- Content: h1 is the section. Admin max 1280px, settings 1120px; two columns from 1100px.
- **Overview:** four tiles (label `--text-xs` muted, number `--text-xl` 600, one muted line), then cards: the usage chart, bars by model in the colours of the chart, columns of active users a day, the five accounts that used most. Bars 6px, full radius; columns 4px rounded at the top. One hue where there is one series.

### Choice cards
A native radio in a card: 72px min, `--radius-md`, 1px border, label 14/500, hint `--text-xs` muted, icon at the right. Chosen: `--color-primary` border on `--color-primary-tint`. Three in a row from 560px. Takes effect at once.

### Settings
Lists are rows split by borders, with icon buttons at the right. Forms open in a dialog (max 560px) that a click outside does not close.

### Switch
36×20 track, full radius, 16px white thumb, inside a 44×44 hit area. Off: `--color-input-border`; on: `--color-primary`. The label sits at the left of its row and names the switch.

### Usage bar
Rows of one white card (1px border, `--radius-md`), split by borders, 14px 16px padding. A row: 10px provider dot + model name 14/500, a 4px bar, then the numbers in `--text-xs` muted: used (foreground, 500) / limit and turns at the left, what is left at the right. The bar is `--color-primary` over `--color-border`; at the limit it is full, `--color-destructive`, and the text at the right says "Đã hết hôm nay" in the same colour. No limit: no bar, "Không giới hạn". On an account's admin page a model with its own limit has the tag "Trần riêng" after its name.
Tag: 22px, `--radius-sm`, `--text-xs`. Neutral: 1px border, muted text. The one that matters ("Admin"): `--color-primary-tint` bg, `--color-primary` text 600. In the model picker "Chỉ chat" is a neutral tag.

Tooltip: foreground bg, background-coloured `--text-xs` text, max 256px, `--radius-md`, `--shadow-pop`; opens on hover (200ms) and on keyboard focus. Never the only place for what a touch user has to know.

### Usage chart
A white card: total tokens 16/600, turns and average in `--text-xs` muted, the numbers of the chosen day, then 30 columns (one UTC day each) stacked by model with 2px between, in the provider colours, 120px high, 150px from 700px. The chosen day has a `--color-primary-tint` background; pointer, drag or arrow keys choose it. Three dates under the plot, a legend with the total of each model below. No gridlines, no chart library. The second model of a provider takes its colour mixed with 45% surface, the third with 55% foreground (`shade-light`, `shade-dark`); the numbers of a day always name the model. A hidden table holds every number for screen readers.

### Table and pager
- The page fills the pane and does not scroll itself: the table's card takes the height left between the search box and the pager. Only its rows scroll (`scrollbar-edge`), the header row sticks, the pager never moves. At most 500px high (a phone held sideways) the title goes, as the top bar has it, and the spacing shrinks, so the pager stays in view.
- Header `--text-xs` 500 muted. Rows 52px, split by borders, hover `--color-background`; numbers right-aligned with tabular figures. The first cell is the row's one link; a click anywhere on the row follows it. From 700px a muted chevron ends the row.
- While the next page loads the rows on screen stay, at 60% opacity and `aria-busy`. A page that fails to load says so in the card, with a retry; the pager stays usable. Until the total of a search is known the pager names only the current page, with "next" off.
- Pager, always one line: rows per page (25, 50, 100) at the left, "1–25 trên 134" in `--text-xs` muted, the pages at the right. If the line is too narrow only that text is cut. Page buttons 44px, the current one `--color-primary-tint` with `--color-primary` 600. More than 7 pages collapse to `1 … 4 5 6 … 12`. Below 700px: `‹ 1 / 6 ›`, and no "Số dòng" label. An arrow at the end is at 40% opacity and keeps the focus.
- Search, page and page size live in the URL. Search waits 300ms and replaces the history entry; page and page size add one.

### Projects
- List: column max 760px like Settings; cards in 1 column, 2 from 700px, 12px gap. Card: white, 1px border, `--radius-md`, 16px padding, name 16/24 600 on one line, description 14/20 muted on at most two, counts in `--text-xs` muted. The whole card is the link.
- Project page: max 1100px. From 1024px two columns, the settings at the right in 320px; below that one column: header, composer, chats, settings. The composer fills its column here, and its "+" menu and slash menu open downward.
- Settings cards: white, 1px border, `--radius-md`, heading 14/600 with its one action at the right. Characters used: a 4px primary bar over `--color-border`, the numbers under it.
- Chat rows on the project page: 52px, split by borders, title 500, day in `--text-xs` muted, ⋯ always shown.
- Top bar in a chat of a project: `<project> / <title>`; the project is a muted link, at most 45% of the width. Both truncate.

### Auth (login / register)
≥1024px: split — form column left, `--color-background` preview panel right (~56%) showing a sample conversation with provider rails. Below 1024px: form only, a strip of provider chips above the heading. Inputs 48px with leading icon; password fields have a show/hide button; focus = primary border + 3px primary glow at 18%. Form-level error sits above the fields; field-level error below its field.

---

## Motion

- Interaction transitions 150–200ms ease-out (hover, menu open, drawer slide 200ms).
- Streaming: text appends as it arrives; a 3-dot pulse shows only before the first token.
- The provider rail drawing down is the only ambient motion inside the app.
- One exception, outside the app: the auth preview panel (≥1024px) plays a scripted conversation on loop — user message appears → 3-dot "thinking" → reply streams word by word with its rail growing → model name fades in → next turn; holds ~2.6s on the finished conversation, fades, restarts. Decorative, so `aria-hidden`.
- `prefers-reduced-motion: reduce` → no rail animation, no pulse (static "Đang trả lời…"), drawer appears without slide, auth preview shows the finished conversation statically.

## Anti-Patterns (Do NOT Use)

- ❌ Heavy chrome
- ❌ Slow response feedback — first visual response < 100ms after send
- ❌ Purple/cyan "AI gradient" washes, glow, or sparkle decoration
- ❌ Provider brand logos or brand colours
- ❌ **Emojis as icons** — use Lucide SVG icons
- ❌ **Missing cursor:pointer** on clickable elements
- ❌ **Layout-shifting hovers** — no scale/translate on hover
- ❌ **Low contrast text** — 4.5:1 minimum
- ❌ **Instant state changes** — 150–300ms transitions
- ❌ **Invisible focus states**
- ❌ Monospace for anything that is not code

## Pre-Delivery Checklist

- [ ] No emojis used as icons (Lucide SVG only)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Hover states with smooth transitions (150–300ms)
- [ ] Text contrast 4.5:1 minimum; control borders 3:1
- [ ] Focus states visible for keyboard navigation
- [ ] `prefers-reduced-motion` respected
- [ ] Responsive: 375px, 768px, 1024px, 1440px
- [ ] No content hidden behind fixed bars (composer never covers the last message)
- [ ] No horizontal scroll on mobile (code blocks scroll inside themselves)
- [ ] Provider name always shown next to its colour
