# ADR-0026 · Tìm web qua server MCP của Exa, chỉ đọc địa chỉ đã biết

> **Ngày:** 2026-12-26
> **Trạng thái:** accepted
> **Liên quan:** FR-35 · FR-28 · NFR-SEC-02 · NFR-REL-01 · ADR-0017

## 1. Bối cảnh

Model chỉ biết tới lúc nó được huấn luyện. Cần một nguồn tìm web miễn phí dùng được với model của mọi nhà cung cấp.

## 2. Quyết định

- Hai công cụ có sẵn, `web_search` và `web_read`, gọi server MCP của Exa qua `McpClientService`. Tên, mô tả và quyền do mình viết trong `web-tools.service.ts`, không đọc danh sách công cụ của Exa.
- Không bắt buộc key; có `EXA_API_KEY` thì gửi kèm.
- `web_read` chỉ mở địa chỉ có trong kết quả tìm của cuộc chat, hoặc do người dùng gõ. Địa chỉ model tự viết ra bị từ chối.
- Bật tắt theo cuộc chat (`Conversation.webSearch`), mặc định tắt.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Tavily | Bắt buộc key, 1 000 lượt mỗi tháng |
| Tìm kiếm có sẵn của Gemini | Chỉ dùng được với model Gemini |
| Server tự tải trang | Phải tự lo chống gọi vào mạng nội bộ, trang cần JavaScript và lọc nội dung |
| Để `web_read` mở mọi địa chỉ | Một trang web có thể dụ model mở `https://ke-xau/?q=<nội dung chat>` |

## 4. Hệ quả

**Được:** mọi model gọi được công cụ đều tìm được web, không cần đăng ký gì.

**Mất / phải chấp nhận:**
- Câu tìm được gửi cho Exa. Prompt dặn model không đưa thông tin riêng vào, nhưng đó không phải hàng rào chắc chắn.
- Hạn mức không key không được Exa công bố và tính chung cho cả server: đông người dùng thì cần key.
- Định dạng kết quả là của Exa: đổi thì mục "Nguồn" và `web_read` mất tác dụng, còn tìm vẫn chạy.

**Điều kiện xem lại quyết định này:** Exa bắt buộc key, hoặc hết lượt thường xuyên.
