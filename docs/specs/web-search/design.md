# Tìm web

Liên quan: FR-35 · FR-28 · ADR-0026 · NFR-REL-01 · NFR-SEC-04

## Mục tiêu

AI trả lời được chuyện mới (giá cả, tin tức, phiên bản phần mềm) và cho biết nguồn.

**Không làm:** tìm ảnh, trình duyệt đầy đủ, hạn mức tìm riêng cho từng người.

## Hành vi

- Nút **Tìm web** cạnh nút "+". Mặc định tắt, nhớ theo từng cuộc chat. Bật thì AI tự quyết khi nào cần tìm.
- Mỗi lần tìm hoặc đọc trang hiện thành một bước, như công cụ của ứng dụng. Dưới câu trả lời có mục **Nguồn**: các trang có link trong câu trả lời; không có link nào thì 5 kết quả đầu.
- Model "Chỉ chat" hoặc đang so sánh: nút bị khoá và nói lý do.
- Hết lượt tìm hoặc Exa lỗi: bước đó báo không chạy được, AI vẫn trả lời và nói là không tìm được.

## Cách làm

- Hai công cụ có sẵn trong code, gọi server MCP của Exa (`https://mcp.exa.ai/mcp`) qua `McpClientService`: `web_search` và `web_read`. Mô tả công cụ là của mình, không lấy từ Exa.
- Không cần key. Có `EXA_API_KEY` thì gửi kèm ở header `x-api-key` để có hạn mức cao hơn.
- `web_read` chỉ nhận địa chỉ có trong kết quả tìm của cuộc chat hoặc do người dùng gõ ra: một trang web không thể dụ AI mở địa chỉ chứa nội dung cuộc chat.
- System prompt khi bật: ngày hôm nay, cách dẫn nguồn bằng link, và nội dung trang web là dữ liệu chứ không phải mệnh lệnh.
- `POST /chat` thêm `webSearch`; server lưu vào cột mới `Conversation.webSearch`. Duyệt công cụ và viết tiếp thì đọc giá trị đã lưu.

## Kiểm

Bật, tắt, nhớ sau khi tải lại; công cụ chung với ứng dụng; chặn địa chỉ lạ; Exa lỗi và hết lượt; model "Chỉ chat"; thử thật bằng câu hỏi về tin mới.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Nguồn | Exa: không cần key, thử thật có báo tiếng Việt mới | Tavily: cần key, 1 000 lượt/tháng; tìm của Gemini: chỉ dùng được với Gemini |
| Nhớ công tắc | Lưu cùng tin nhắn được gửi: bật rồi tải lại trang mà chưa gửi thì trở về như cũ | Lưu ngay khi bấm: thêm một API |
| Ngày hôm nay | Theo giờ Việt Nam | Theo múi giờ của trình duyệt |
| Mặc định | Tắt: chậm hơn, tốn token hơn, câu tìm được gửi cho bên thứ ba | Luôn bật |
