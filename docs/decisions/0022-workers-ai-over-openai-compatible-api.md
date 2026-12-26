# ADR-0022 · Gọi Cloudflare Workers AI qua API tương thích OpenAI, tắt suy luận, tự đếm hạn mức

> **Ngày:** 2026-12-26
> **Trạng thái:** accepted
> **Liên quan:** FR-05 · FR-25 · NFR-REL-01 · ADR-0002 · ADR-0014

## 1. Bối cảnh

Thêm Cloudflare Workers AI làm nhà cung cấp. Server chạy bằng Node, không chạy trên Workers, nên chỉ dùng được REST API.
Gói miễn phí cho 10 000 neuron mỗi ngày, chung cho mọi model, tính lại lúc 00:00 UTC.

## 2. Quyết định

Dùng `@ai-sdk/openai-compatible` với `…/accounts/{id}/ai/v1`, gói trong `server/src/modules/ai/workers-ai.ts`. Mọi request gửi kèm
`max_completion_tokens` và `chat_template_kwargs.enable_thinking = false`. Model đầu tiên: Gemma 4 26B.
Hạn mức tự đếm theo ngày UTC như Gemini (`CountedQuotaAdapter`), trần do admin nhập.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| `workers-ai-provider` | Làm trước hết cho binding trong Workers; kéo thêm các gói provider khác làm peer dependency |
| Endpoint gốc `/ai/run/{model}` | Phải tự viết phần đọc stream và gọi công cụ mà AI SDK đã có |
| `glm-4.7-flash` | Thử thật 26.12.2026: 2 trong 5 lần không viết chữ nào ở bước kết luận (`toolChoice: 'none'`), tiếng Việt kém hơn Gemma |
| `gpt-oss-120b`, `gpt-oss-20b` | Thử thật 26.12.2026: chat thường tốt, nhưng 6 trong 10 lần vẫn gọi công cụ ở bước kết luận nên thành lỗi. Bỏ danh sách công cụ ở bước đó cũng không đủ (đạt 6/10 và 0/10; Gemma 10/10). Ngoài ra không nhận `content: null` của tin gọi công cụ |
| `llama-3.3-70b` | Token đầu ra tốn khoảng 7 lần Gemma 4: hết hạn mức miễn phí rất nhanh |
| Để model suy luận | Phần suy luận không hiển thị nhưng vẫn có thể tốn neuron, và ăn vào 30 giây chờ chữ đầu tiên |

## 4. Hệ quả

**Được:**
- Không có code riêng cho stream, công cụ hay lỗi; thêm model là thêm một mục trong `models.config.ts`.

**Mất / phải chấp nhận:**
- Câu hỏi khó có thể được trả lời kém hơn khi có suy luận.
- Thẻ hạn mức hiện lượt gọi và token, không hiện neuron (backlog).
- Model thêm sau phải nhận được hai tham số gửi kèm ở trên.

**Điều kiện xem lại quyết định này:** cần đếm neuron (câu trả lời có trường `usage.neurons`, chưa dùng), hoặc app hiển thị phần suy luận.
