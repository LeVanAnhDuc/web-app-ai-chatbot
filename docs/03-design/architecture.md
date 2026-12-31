# Kiến trúc

> **Trả lời:** Hệ thống ghép lại thế nào, ranh giới giữa các phần ở đâu?
> **Trạng thái:** 🟡 một phần — thiết kế đã chốt; code phần 1 (auth + khung app) và phần 2 (module `ai`, `chat`, `conversations` ở mức đọc một cuộc chat) và phần 3 (`conversations` liệt kê phân trang theo con trỏ, đổi tên, xoá) đã có; đợt 2 thêm `search`, phân trang tin nhắn, sửa tin, `settings`, `skills`, `projects`, so sánh hai model; mức dùng thêm `usage`, `quota`, `admin`; ứng dụng phần 1 thêm `plugins`, phần 2 thêm đăng nhập và duyệt công cụ, phần 3 thêm skill của gói và ứng dụng thêm bằng địa chỉ
> **Cập nhật:** 2026-12-31 · commit —
> **Cập nhật khi:** thêm/bỏ một module hoặc service · đổi cách hai module nói chuyện

<!-- CÁCH ĐIỀN
Mức độ: C4 mức 1 (context) và mức 2 (container). KHÔNG đi xuống class hay function —
đó là code, và code là bản mô tả chính xác nhất của chính nó.

Mục 3 (ranh giới module) là mục AI dùng nhiều nhất: nó quyết định code mới nên đặt
ở đâu. Viết mỗi module một dòng: tên · trách nhiệm một câu · được phép gọi ai.

Mục 5 chỉ ghi TÊN công nghệ + số ADR. LÝ DO chọn nằm trong ADR, không nằm đây —
nếu lý do bị chép vào đây thì hai bản sẽ lệch.

KHÔNG chứa: lý do chọn công nghệ (-> decisions/), bất biến (-> invariants.md),
schema chi tiết (-> file schema của ORM), danh sách chức năng (-> 02-requirements/scope.md).
-->

## 1. Context — hệ thống nằm giữa ai với ai

```mermaid
graph LR
  User[Người dùng — trình duyệt] --> App[AI Chatbot]
  App --> DB[(PostgreSQL)]
  App --> Gemini[Google Gemini API]
  App --> Groq[Groq API]
  App --> OR[OpenRouter API]
  App --> CF[Cloudflare Workers AI]
  App --> Vaaya[Vaaya]
  App --> Apps["Ứng dụng ngoài — server MCP"]
  App --> Auth["Máy chủ đăng nhập của ứng dụng — OAuth"]
  User -->|đăng nhập| Auth
```

## 2. Container — hệ thống gồm những khối chạy được nào

```mermaid
graph TD
  Browser[Trình duyệt] -->|HTML, JS| Web["client/ — Next.js :3400"]
  Browser -->|"JSON + SSE, cookie JWT (CORS credentials)"| API["server/ — NestJS :5400"]
  Web -->|"server-side: GET /auth/me, chuyển tiếp cookie"| API
  API -->|Prisma| DB[(PostgreSQL aichatbot)]
  API -->|"AI SDK streamText + đọc hạn mức key OpenRouter, HTTPS"| Providers[Gemini · Groq · OpenRouter · Cloudflare · Vaaya]
  API -->|"MCP qua HTTPS, chặn địa chỉ nội bộ"| Apps["Ứng dụng: gói trong server/marketplace, hoặc địa chỉ người dùng thêm"]
  API -->|"OAuth qua HTTPS, cùng bộ chặn"| AuthSrv[Máy chủ đăng nhập của ứng dụng]
  Browser -->|"chuyển trang đăng nhập, quay về /plugins/callback"| AuthSrv
```

API key của nhà cung cấp chỉ nằm ở `server/`. Trình duyệt không bao giờ gọi thẳng nhà cung cấp. Token của ứng dụng cũng chỉ ở server.

## 3. Module và ranh giới

**server/** — mỗi module dưới đây nằm ở `server/src/modules/<tên>/`, riêng `prisma` ở `server/src/infrastructure/database/`. `common`, `config`, `infrastructure` không import từ `modules` (ADR-0015).

| Module | Trách nhiệm một câu | Được phép gọi | **Không** được gọi |
| --- | --- | --- | --- |
| `prisma` | Cung cấp PrismaClient dùng chung | — | — |
| `users` | Tạo / tìm người dùng, băm và kiểm mật khẩu, đọc / ghi chỉ dẫn riêng | `prisma` | `auth`, `chat` |
| `auth` | Đăng ký, đăng nhập, đăng xuất, refresh, phát/kiểm JWT, guard xác thực, cookie | `users` | `chat`, `conversations` |
| `ai` (phần 2, đã có) | Danh mục model (`models.config.ts`), tạo model AI SDK từ cấu hình + key trong env, chuẩn hoá lỗi nhà cung cấp; `ModelSwitchesService` lọc theo model admin đã tắt (ADR-0033) | `prisma` (chỉ `ModelSwitchesService`), `auth` (guard) | `chat`, `usage`, `admin` |
| `chat` (phần 2, đã có) | Nhận tin nhắn, ghép system prompt (`system-prompt.ts`), gọi `ai`, stream về client, lưu tin khi xong; so sánh hai model (`POST /chat/compare`); nhận quyết định duyệt công cụ và chạy tiếp (`POST /chat/approvals`) | `ai`, `conversations`, `skills` (tra skill được gọi), `projects` (chỉ dẫn + tài liệu của cuộc chat), `users` (chỉ để đọc chỉ dẫn riêng), `usage` (kiểm trần, đếm token), `plugins` (`PluginToolsService`: công cụ của lượt; `PluginsService.skillFor`: skill của gói) | `prisma` |
| `conversations` (đã có: đọc một cuộc chat theo trang `GET /conversations/:id[?around=]` + `GET /conversations/:id/messages`, liệt kê `GET /conversations[?projectId=]`, đổi tên `PATCH /conversations/:id`, xoá `DELETE /conversations/:id`, chọn một câu `POST /conversations/:id/compare/:compareId/pick`) | Cuộc chat + tin nhắn của người sở hữu | `prisma`, `projects` (chỉ để kiểm quyền với `projectId`), hàm thuần `answer-parts` của `chat` (đọc phần công cụ đã lưu) | `ai` |
| `search` (đợt 2, đã có) | Tìm project theo tên, cuộc chat theo tên và nội dung tin nhắn (`GET /search`); giữ hàm chuẩn hoá chữ mà `conversations` và `projects` gọi khi ghi (ADR-0007) | `prisma`, hàm đọc con trỏ trang của `conversations` | `ai`, `chat` |
| `settings` | `GET` / `PUT /settings/instructions` | `users` | `chat` |
| `skills` | Tạo, liệt kê, sửa, xoá skill của người sở hữu; `findOwned` cho `chat` | `prisma` | `chat`, `conversations` |
| `projects` | Tạo, liệt kê, sửa, xoá project và tài liệu của người sở hữu; `findOwned`, `loadForPrompt`, `touch` cho `chat` | `prisma`, `ai` (chỉ danh mục model, để kiểm model mặc định) | `chat`, `conversations` |
| `plugins` | Đọc gói trong `server/marketplace/` lúc khởi động (ADR-0017); cài (từ gói hoặc từ địa chỉ; `app-source.ts` đưa cả hai về một dạng, ADR-0021), bật tắt, gỡ, đăng nhập (OAuth, token mã hoá) và đặt quyền công cụ cho ứng dụng của người sở hữu; đưa công cụ của lượt cho `chat`; ra ngoài chỉ qua `McpClientService` (MCP) và `PluginAuthService` (đăng nhập), cùng `createOutboundFetch` | `prisma`, `auth` (guard) | `chat`, `conversations`, `ai` |
| `usage` | Bộ đếm token theo ngày, trần mặc định / trần riêng, kiểm trần (ADR-0012); `GET /usage/today`, `/usage/history` | `prisma`, `ai` (danh mục model), `auth` (guard) | `chat`, `admin`, `quota` |
| `quota` | Đọc hạn mức key ở từng nhà cung cấp qua adapter; đặt trần của key do admin nhập (ADR-0014) | `prisma`, `ai` (danh mục model), hàm ngày của `usage` | `chat`, `admin` |
| `admin` | Route `/admin/*` sau `AccessGuard` + `AdminGuard` (ADR-0013): nhà cung cấp, bật tắt model, trần, tài khoản, quyền | `auth`, `ai` (`ModelSwitchesService`), `users` (đọc role), `usage`, `quota`, `prisma` (danh sách tài khoản, đổi role), `containsAll` của `search` | `chat`, `conversations` |

**client/** — nằm trong `client/src/`, import đi một chiều từ trên xuống, ESLint chặn chiều ngược (ADR-0016).

| Thư mục | Trách nhiệm một câu | Được import |
| --- | --- | --- |
| `app/` | Route: `(auth)/` đăng nhập, đăng ký · `(app)/` khung app cần đăng nhập · `(app)/admin` quản trị | mọi tầng dưới |
| `views/` | Một thư mục mỗi màn hình (mức dùng của mình nằm trong `Settings`) | `layouts` trở xuống, **không** view khác |
| `layouts/` | `SignedIn` (dữ liệu đã tải), `AppShell` (sidebar chat, tìm kiếm), `ConsoleShell` (quản trị, cài đặt), `AuthShell`, `SessionGate` | `components` trở xuống |
| `components/` | Dùng chung; `Chat/` là màn chat cho ba nơi, `ui/` là shadcn | `contexts` trở xuống |
| `contexts/`, `hooks/` | React Query và trạng thái dùng chung | `requests` trở xuống |
| `requests/` | Gọi server, một file mỗi tính năng; `server.ts` cho server component | `libs`, `constants` |
| `libs/`, `constants/` | `libs/api` (fetch, làm mới phiên), hàm thuần, query key | — |
| `locales/vi/` | Chuỗi hiển thị, một file mỗi namespace | — |

## 4. Luồng dữ liệu của đường đi quan trọng nhất

**Gửi một tin nhắn (phần 2, viết trước để các phần sau theo):**
1. `useChat` gửi `POST /chat` tới NestJS với cookie `access_token`: id cuộc chat, tin nhắn mới, model đã chọn.
2. Guard `auth` kiểm JWT trong cookie `access_token` → `userId`. Không có / hết hạn → 401 (client refresh rồi gửi lại).
3. DTO validate → `chat` kiểm cuộc chat thuộc người dùng (qua `conversations`); cuộc chat mới có `projectId` thì kiểm project thuộc người dùng rồi gắn vào ngay lúc tạo, về sau `projectId` client gửi bị bỏ qua. Lấy khoá của cuộc chat, lưu tin. Tin có `skillId` → tra skill (của gói thì hỏi `plugins`) trước khi lưu gì (không còn → `400`), chép tên và nội dung vào tin. Có `replaceFrom` (sửa tin) thì so các tin phía sau với `removes` (có tin ngoài danh sách → `409`, không xoá gì), xoá tin đó và mọi tin sau rồi thêm tin mới trong một transaction; có `keepSkill` thì tin mới mang theo bản chép skill của tin gốc. Sau đó nạp lịch sử bằng truy vấn riêng, không phụ thuộc trang đang hiển thị.
4. `chat` đọc project từ cuộc chat đã lưu, trong khoá, ở mỗi lượt; ghép chỉ dẫn riêng (trừ khi project đã tắt) + chỉ dẫn và tài liệu của project + bản chép skill của tin đang trả lời thành `instructions`, gọi `ai` lấy model → `streamText()` → `pipeUIMessageStreamToResponse()` stream về trình duyệt.
5. Khi stream xong (hoặc bị dừng) → lưu tin nhắn người dùng + câu trả lời kèm model id.
6. Lỗi nhà cung cấp → `ai` chuẩn hoá thành mã lỗi (`PROVIDER_RATE_LIMITED`, `PROVIDER_TIMEOUT`, …) → client hiện khung lỗi.

**Kiểm trần và đếm token (ADR-0012), cho cả `POST /chat` và `/chat/compare`:**
1. Xác định model xong, `chat` gọi `UsageService.assertWithinQuota` trước mọi lệnh ghi; hết trần → `429 QUOTA_EXCEEDED`.
2. Mỗi lần gọi model kết thúc (`answer-stream.ts` tính số token), `chat` lưu câu trả lời rồi gọi `UsageService.record`: cộng vào `UsageDaily` (ngày UTC) và `ProviderUsageDaily` (ngày theo múi giờ nhà cung cấp), sau đó mới báo client đã xong.

**Dùng công cụ của ứng dụng trong một câu trả lời (FR-28, FR-31):**
1. `PluginToolsService.forTurn` lấy ứng dụng đã cài, đang bật, không bị tắt trong cuộc chat; định nghĩa công cụ đọc từ `UserPlugin.tools`, không hỏi lại ứng dụng.
2. Model gọi công cụ mà quyền cho tự chạy → server gọi ứng dụng qua `McpClientService` → kết quả (cắt ở 16 000 ký tự) vào bước sau. Tối đa 8 bước có công cụ, rồi một lần gọi cuối không có công cụ.
3. Các bước lưu trong `Message.parts` của cùng câu trả lời và gửi lại cho model ở lượt sau; token của mọi bước cộng vào một lần `record`.
4. Không có ứng dụng nào thì request gửi model giống hệt khi chưa có tính năng này.

**Đăng nhập một ứng dụng (FR-27, ADR-0018):**
1. `POST /plugins` hoặc `POST /plugins/:id/connect` → `PluginAuthService` tìm máy chủ đăng nhập, đăng ký client, lưu một lần đăng nhập dở (mã hoá), trả địa chỉ; trình duyệt chuyển trang. Địa chỉ tự dán đi vào đây khi ứng dụng trả `401`, và người dùng thấy tên miền trước khi chuyển trang (ADR-0021).
2. Ứng dụng đưa về `/plugins/callback`; trang gửi `POST /plugins/oauth/callback`. Server đổi code lấy token, đọc danh sách công cụ, rồi mới đặt ứng dụng là `ready`.
3. Khi gọi công cụ, token được làm mới nếu sắp hết hạn; bị từ chối thì ứng dụng thành `needs_auth`.

**Duyệt một lệnh gọi (FR-29, ADR-0019, ADR-0020):**
1. Lệnh gọi phải hỏi không được chạy: câu trả lời lưu với `waiting`, stream kết thúc.
2. `POST /chat/approvals` → khoá cuộc chat → chuyển `waiting` sang đã nhận bằng một lệnh có điều kiện, công cụ được cho phép ghi là "không rõ" → chạy từng công cụ, lưu sau mỗi cái → model viết tiếp vào cùng tin nhắn.

**So sánh hai model (ADR-0010):**
1. `useCompare` gửi `POST /chat/compare`: như trên nhưng có hai model, không kèm sửa tin. Kiểm tra, khoá, lưu câu hỏi và ghép ngữ cảnh dùng chung `ChatService.runTurn` với `POST /chat`, nên trong project cả hai model nhận cùng chỉ dẫn và tài liệu, và cuộc chat mới thuộc project đó (bất biến 21).
2. `CompareService` gọi hai model cùng lúc, gửi cả hai trong một SSE stream (`start`, `delta`, `end` theo từng bên, `done` sau khi đã lưu). Một bên lỗi không dừng bên kia; đóng kết nối thì dừng cả hai và lưu phần đã có.
3. Ít nhất một câu chọn được → lưu cả cặp với `picked = null`. Từ đó `POST /chat` và `/chat/compare` trả `409 COMPARE_PENDING` cho tới khi có lựa chọn; sửa một tin cũ thì vẫn được.
4. `POST /conversations/:id/compare/:compareId/pick` đặt `picked`; câu được chọn là câu trả lời duy nhất mà ngữ cảnh, tìm kiếm và "tạo lại" thấy.

**Mở một cuộc chat và đọc tin cũ (ADR-0011):**
1. Trang `/c/<id>` lấy 30 tin mới nhất + `olderCursor`; `useChat` giữ phần này.
2. Cuộn gần tới đầu → `GET /conversations/:id/messages?cursor=` → trang cũ vào `useOlderMessages`, không vào `useChat`.
3. `/c/<id>?m=<messageId>` (kết quả tìm kiếm): tin chưa tải thì `GET /conversations/:id?around=` lấy một đoạn liền mạch tới tin mới nhất, cuộn tới tin rồi bỏ `m` khỏi URL.

## 5. Tech stack

| Lớp | Công nghệ | Biện minh |
| --- | --- | --- |
| Monorepo | pnpm 10 workspace: `shared/`, `server/`, `client/` | ADR-0002 |
| Backend | NestJS + class-validator | ADR-0002 |
| Datastore | PostgreSQL + Prisma | ADR-0002 |
| Gọi AI | AI SDK (`ai`, `@ai-sdk/google`, `@openrouter/ai-sdk-provider`, `@ai-sdk/openai-compatible` cho Cloudflare, Groq, Vaaya) | ADR-0002, ADR-0022, ADR-0023 |
| Ứng dụng ngoài | MCP và OAuth (`@ai-sdk/mcp`), `guarded-fetch` | ADR-0017 |
| Mã hoá token ứng dụng | AES-256-GCM (`node:crypto`) | ADR-0018 |
| Frontend | Next.js App Router + Tailwind + shadcn/ui + `@ai-sdk/react` + next-intl | ADR-0002 · ADR-0001 |
| Xác thực | argon2id + JWT access/refresh (`@nestjs/jwt`) trong cookie httpOnly | ADR-0003 · ADR-0004 |
