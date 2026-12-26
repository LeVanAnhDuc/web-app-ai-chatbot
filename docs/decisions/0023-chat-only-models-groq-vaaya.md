# ADR-0023 · Nhiều model mỗi nhà cung cấp, model không dùng được công cụ thì gắn nhãn "Chỉ chat"

> **Ngày:** 2026-12-26
> **Trạng thái:** accepted
> **Liên quan:** FR-05 · FR-25 · FR-28 · ADR-0014 · ADR-0022

## 1. Bối cảnh

Người dùng muốn chọn nhiều model ở mỗi nhà cung cấp. Thử thật ngày 26.12.2026 (tiếng Việt, một lần gọi công cụ, bước kết luận với
`toolChoice: 'none'`): nhiều model chat tốt nhưng hỏng khi có công cụ, nhất là ở bước kết luận.

| Model | Chat | Công cụ và bước kết luận |
| --- | --- | --- |
| OpenRouter · Nemotron 3.5 Super VL | đạt | đạt (3/3) |
| Vaaya · DeepSeek V4.1 Flash, GPT-OSS 120B, Gemma 4 26B | đạt | đạt (6/6 mỗi model) |
| Gemini 3.1 Flash-Lite | đạt | một lần trả lời rỗng sau khi gọi công cụ |
| Groq · GPT-OSS 120B | đạt | kết luận 5/6; không nhận lại phần suy luận của lượt trước |
| Groq · Qwen 3.8 27B | đạt, có lúc sai chi tiết | gọi được, kết luận 0/6 |
| Cloudflare · GPT-OSS 120B | đạt | kết luận 4/10 (ADR-0022) |

## 2. Quyết định

- Model có cờ `chatOnly` trong `models.config.ts`. Server không đưa công cụ cho nó và bỏ các lệnh gọi cũ khỏi lịch sử gửi đi
  (`withoutToolCalls`): thấy lệnh gọi cũ, model hay tự gọi tiếp. Client hiện nhãn "Chỉ chat" kèm giải thích, và báo khi có ứng dụng đang bật mà model không dùng được.
- Groq và Vaaya đi qua `@ai-sdk/openai-compatible` như Cloudflare (`compatible-providers.ts`). Groq giảm hoặc tắt suy luận và chỉ nhận 12 000 ký tự lịch sử, vì mỗi model có 8 000 token/phút.
- Hạn mức của Groq và Vaaya tự đếm theo ngày UTC, trần do admin nhập.
- Model có ở nhiều nhà cung cấp thì tên kèm nhà cung cấp ("GPT-OSS 120B · Groq").

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Chỉ nhận model đạt mọi mặt | Không có Groq, nhà cung cấp trả lời nhanh nhất |
| Bỏ danh sách công cụ ở bước kết luận | GPT-OSS vẫn hỏng (ADR-0022) |
| Đọc hạn mức Groq từ header của mỗi lượt gọi | Cần thêm đường đưa header tới adapter (ADR-0014); tự đếm là đủ để admin theo dõi |
| Groq GPT-OSS 20B; Gemini 3.5–3.8 Flash | Trả lời sai kiến thức; quá tải (503), trả lời rỗng hoặc chờ 17–18 giây |

## 4. Hệ quả

**Được:** thêm một model chỉ là thêm một mục cấu hình, kể cả model không dùng được công cụ.

**Mất / phải chấp nhận:**
- Model "Chỉ chat" không biết kết quả công cụ của các câu trước, ngoài những gì câu trả lời đã viết ra. "Thử lại" một câu dở có công cụ bằng model này thì nó trả lời lại từ đầu câu hỏi.
- Nội dung chat với model Vaaya đi qua một bên trung gian.
- Giờ làm mới trên thẻ hạn mức của Groq và Vaaya là của bộ đếm, không phải của nhà cung cấp.

**Điều kiện xem lại quyết định này:** nhà cung cấp sửa lỗi gọi công cụ; Google tắt Gemini 3.1 Flash-Lite (đã nằm trong danh sách ngừng hỗ trợ).
