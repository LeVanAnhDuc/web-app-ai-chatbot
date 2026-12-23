# Kiến trúc

> **Trả lời:** Hệ thống ghép lại thế nào, ranh giới giữa các phần ở đâu?
> **Trạng thái:** 🟡 một phần — thiết kế đã chốt; code phần 1 (auth + khung app) và phần 2 (module `ai`, `chat`, `conversations` ở mức đọc một cuộc chat) và phần 3 (`conversations` liệt kê phân trang theo con trỏ, đổi tên, xoá) đã có; đợt 2 thêm `settings`, `skills`
> **Cập nhật:** 2026-12-23 · commit —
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
```

## 2. Container — hệ thống gồm những khối chạy được nào

```mermaid
graph TD
  Browser[Trình duyệt] -->|HTML, JS| Web["client/ — Next.js :3400"]
  Browser -->|"JSON + SSE, cookie JWT (CORS credentials)"| API["server/ — NestJS :5400"]
  Web -->|"server-side: GET /auth/me, chuyển tiếp cookie"| API
  API -->|Prisma| DB[(PostgreSQL aichatbot)]
  API -->|"AI SDK streamText, HTTPS"| Providers[Gemini · Groq · OpenRouter]
```

API key của nhà cung cấp chỉ nằm ở `server/`. Trình duyệt không bao giờ gọi thẳng nhà cung cấp.

## 3. Module và ranh giới

**server/**

| Module | Trách nhiệm một câu | Được phép gọi | **Không** được gọi |
| --- | --- | --- | --- |
| `prisma` | Cung cấp PrismaClient dùng chung | — | — |
| `users` | Tạo / tìm người dùng, băm và kiểm mật khẩu, đọc / ghi chỉ dẫn riêng | `prisma` | `auth`, `chat` |
| `auth` | Đăng ký, đăng nhập, đăng xuất, refresh, phát/kiểm JWT, guard xác thực, cookie | `users` | `chat`, `conversations` |
| `ai` (phần 2, đã có) | Danh mục model (`models.config.ts`), tạo model AI SDK từ cấu hình + key trong env, chuẩn hoá lỗi nhà cung cấp | — | `prisma` |
| `chat` (phần 2, đã có) | Nhận tin nhắn, ghép system prompt (`system-prompt.ts`), gọi `ai`, stream về client, lưu tin khi xong | `ai`, `conversations`, `skills` (tra skill được gọi), `users` (chỉ để đọc chỉ dẫn riêng) | `prisma` |
| `settings` | `GET` / `PUT /settings/instructions` | `users` | `chat` |
| `skills` | Tạo, liệt kê, sửa, xoá skill của người sở hữu; `findOwned` cho `chat` | `prisma` | `chat`, `conversations` |
| `conversations` (đã có: đọc một cuộc chat, liệt kê `GET /conversations`, đổi tên `PATCH /conversations/:id`, xoá `DELETE /conversations/:id`) | Cuộc chat + tin nhắn của người sở hữu | `prisma` | `ai` |

**client/** — `app/(auth)/` trang đăng nhập/đăng ký · `app/(app)/` khung app cần đăng nhập · `lib/api` gọi server · `components/ui` (shadcn) · `messages/vi.json` chuỗi hiển thị.

## 4. Luồng dữ liệu của đường đi quan trọng nhất

**Gửi một tin nhắn (phần 2, viết trước để các phần sau theo):**
1. `useChat` gửi `POST /chat` tới NestJS với cookie `access_token`: id cuộc chat, tin nhắn mới, model đã chọn.
2. Guard `auth` kiểm JWT trong cookie `access_token` → `userId`. Không có / hết hạn → 401 (client refresh rồi gửi lại).
3. DTO validate → `chat` kiểm cuộc chat thuộc người dùng (qua `conversations`), nạp lịch sử. Tin có `skillId` → chép skill vào tin nhắn khi lưu; skill không còn → 400, chưa lưu gì.
4. `chat` ghép chỉ dẫn riêng + bản chép skill của tin đang trả lời thành `instructions`, gọi `ai` lấy model → `streamText()` → `pipeUIMessageStreamToResponse()` stream về trình duyệt.
5. Khi stream xong (hoặc bị dừng) → lưu tin nhắn người dùng + câu trả lời kèm model id.
6. Lỗi nhà cung cấp → `ai` chuẩn hoá thành mã lỗi (`PROVIDER_RATE_LIMITED`, `PROVIDER_TIMEOUT`, …) → client hiện khung lỗi.

## 5. Tech stack

| Lớp | Công nghệ | Biện minh |
| --- | --- | --- |
| Monorepo | pnpm 10 workspace: `shared/`, `server/`, `client/` | ADR-0002 |
| Backend | NestJS + class-validator | ADR-0002 |
| Datastore | PostgreSQL + Prisma | ADR-0002 |
| Gọi AI | AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/groq`, `@openrouter/ai-sdk-provider`) | ADR-0002 |
| Frontend | Next.js App Router + Tailwind + shadcn/ui + `@ai-sdk/react` + next-intl | ADR-0002 · ADR-0001 |
| Xác thực | argon2id + JWT access/refresh (`@nestjs/jwt`) trong cookie httpOnly | ADR-0003 · ADR-0004 |
