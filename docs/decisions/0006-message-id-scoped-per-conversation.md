# ADR-0006 · Khoá chính của Message là (conversationId, id): id tin nhắn chỉ duy nhất trong một cuộc chat

> **Ngày:** 2026-12-21
> **Trạng thái:** accepted
> **Liên quan:** FR-04 · FR-06 · NFR-SEC-01 · ADR-0002

## 1. Bối cảnh

`id` của tin nhắn do **client** sinh (AI SDK `useChat` tự đặt id cho tin nhắn lạc quan trước khi
server trả lời). Khi `id` là khoá chính toàn cục, việc gửi một id đã tồn tại ở **cuộc chat của
người khác** cũng làm server trả `409 CHAT_DUPLICATE` — kẻ tấn công thăm dò được "id này có tồn
tại ở đâu đó không" xuyên ranh giới tài khoản (cross-tenant existence oracle). Lỗ hổng này do quét
bảo mật phát hiện ở phần 2.

## 2. Quyết định

Bảng `Message` dùng khoá chính ghép `@@id([conversationId, id])`. Mọi truy vấn tin nhắn luôn kèm
`conversationId` đã được xác thực thuộc về người dùng hiện tại; `CHAT_DUPLICATE` chỉ có thể xảy ra
trong chính cuộc chat của người gửi.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Server tự sinh id tin nhắn | Phá cơ chế id lạc quan của `useChat`: id phía client và phía DB lệch nhau, phải ánh xạ lại khi stream xong |
| Giữ khoá chính toàn cục, chỉ giới hạn truy vấn tra cứu theo cuộc chat | Va chạm khoá chính lúc `INSERT` vẫn lộ ra id đã tồn tại ở cuộc chat khác |

## 4. Hệ quả

**Được:** không còn cách hỏi dò id của người khác; id client sinh trùng nhau giữa hai người dùng
là bình thường, không lỗi.

**Mất / phải chấp nhận:**
- Không thể tra một tin nhắn chỉ bằng `id` — luôn cần `conversationId`.
- Khoá ngoại hoặc bảng sau này trỏ tới `Message` phải mang cả hai cột.

**Điều kiện xem lại quyết định này:** khi id tin nhắn chuyển sang do server sinh (ví dụ bỏ `useChat`).
