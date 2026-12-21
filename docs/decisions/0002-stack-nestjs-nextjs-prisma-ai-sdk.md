# ADR-0002 · NestJS + Next.js trong một pnpm workspace, Prisma + PostgreSQL, AI SDK stream qua SSE

> **Ngày:** 2026-12-21
> **Trạng thái:** accepted
> **Liên quan:** FR-04 · FR-05 · FR-06 · NFR-REL-01

## 1. Bối cảnh

Dự án mới, chưa có code. Người dùng muốn NestJS làm backend và Next.js làm frontend, dữ liệu ở
PostgreSQL. Lõi sản phẩm là chat với nhiều nhà cung cấp AI miễn phí (Gemini, Groq, OpenRouter),
câu trả lời chạy dần như ChatGPT, dừng được, tạo lại được. Workspace đã có Match CV dùng
NestJS + Prisma + PostgreSQL — quy ước có sẵn để theo.

## 2. Quyết định

Một repo, pnpm workspace hai gói: `server/` (NestJS + Prisma + PostgreSQL) và `client/`
(Next.js App Router + Tailwind + shadcn/ui). Gọi AI bằng AI SDK (`ai` + các gói `@ai-sdk/*`)
trong NestJS: `streamText()` rồi `pipeUIMessageStreamToResponse()` trả stream qua HTTP (SSE).
Client dùng `useChat()` của `@ai-sdk/react`, trỏ thẳng tới API NestJS (CORS có credentials),
không đi qua Next.js. Server dev `:5400`, client dev `:3400`.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Next.js fullstack (route handler làm backend) | Người dùng muốn học NestJS làm backend riêng |
| Tự viết adapter cho từng nhà cung cấp + SSE thuần | Mỗi nhà cung cấp một định dạng stream và lỗi; dừng/tạo lại/thử lại phải tự làm — nhiều code, dễ lỗi, không phải mục tiêu chính |
| WebSocket (Socket.IO) | Chat với AI là một request → một luồng trả lời; SSE đủ, WebSocket thêm quản lý kết nối và xác thực socket mà không được gì |
| Chỉ dùng OpenRouter (một key, nhiều model) | Trái yêu cầu người dùng chọn được nhà cung cấp |
| Next.js proxy (`rewrites`) tới NestJS | Thêm một chặng có thể đệm (buffer) stream; gọi thẳng + CORS đơn giản hơn để gỡ lỗi |
| TypeORM | Match CV đã dùng Prisma; giữ một cách làm trong workspace |

## 4. Hệ quả

**Được:**
- Thêm nhà cung cấp = thêm một gói `@ai-sdk/*` và một dòng cấu hình model.
- Phía client có sẵn trạng thái stream, dừng, tạo lại, lỗi.

**Mất / phải chấp nhận:**
- Gắn với định dạng tin nhắn (UIMessage) của AI SDK — lưu DB theo định dạng này.
- Hai origin khác cổng: cần CORS có credentials và cookie đặt đúng (xem ADR-0004).
- Hai tiến trình dev phải chạy cùng lúc.

**Điều kiện xem lại quyết định này:** AI SDK đổi định dạng stream/tin nhắn không tương thích ngược, hoặc cần chat realtime giữa nhiều người.
