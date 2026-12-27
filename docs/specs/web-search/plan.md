# Tìm web – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Cách làm:** `WebToolsService.toolsFor(conversationId)` trả hai công cụ, `ChatService` ghép chung với công cụ của ứng dụng; trình duyệt đọc nguồn từ kết quả đã lưu trong câu trả lời.

**Dễ sai:** kết quả dài đẩy mất kết quả sau · địa chỉ viết khác nhau (`www`, dấu `/` cuối) · duyệt công cụ xong thì mất quyền tìm · model "Chỉ chat" nhận công cụ · tab khác ghi đè công tắc.

- [x] **1. Đọc kết quả** — `webPages` (shared), `webUrlKey`, `typedWebUrls`; unit test.
- [x] **2. Công cụ** — `WebToolsService`, `EXA_API_KEY`; Exa giả trong e2e `chat-web.e2e-spec.ts`.
- [x] **3. Lượt chat** — `webSearch` trong `POST /chat`, cột `Conversation.webSearch`, system prompt, duyệt công cụ.
- [x] **4. Client** — `WebToggle`, `Sources`, `webSources`.
- [x] **5. Thử thật** — hỏi giá vàng hôm nay bằng DeepSeek; 375 và 1440.
- [x] **6. Tài liệu** — FR-35, ADR-0026, README, `.env.example`.
