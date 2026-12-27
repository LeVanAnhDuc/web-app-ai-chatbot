# File của tôi

Liên quan: FR-44 · FR-45 · FR-46 · FR-36 · US-10 · ADR-0031 · ADR-0027

## Mục tiêu

Người dùng thấy mọi file mình đã gửi, xem lại được file như xem ảnh, và xoá được file.

**Không làm:** tìm và lọc file, gửi lại một file cũ, đổi tên, xoá nhiều file cùng lúc, thư mục.

## Hành vi

- Cài đặt → **File của tôi**: danh sách mới nhất trước, dung lượng đã dùng trên 200 MB, tên, cỡ, ngày gửi, link mở đúng tin nhắn chứa file.
- Bấm một file, ở đây hay trong tin nhắn, mở khung xem lớn:
  - Ảnh: ảnh đầy đủ.
  - PDF: tab "Trang" hiện trang thật, tab "Chữ AI đọc được" hiện đúng phần chữ AI nhận.
  - File chữ, và PDF gửi trước bản này: chỉ có phần chữ.
- Có nút tải về khi bản gốc được giữ (ảnh, PDF).
- **Xoá** luôn hỏi lại. File mất khỏi tin nhắn, tin nhắn vẫn còn, AI không đọc lại được. Câu trả lời cũ có nhắc tới nội dung file thì giữ nguyên.

## Cách làm

- Giữ byte gốc của PDF cạnh phần chữ; cả hai tính vào 200 MB (ADR-0031).
- `GET /files`, `DELETE /files/:id`, `GET /attachments/:id/text`; `GET /attachments/:id/content` trả thêm PDF, luôn kèm `Content-Disposition: attachment`.
- PDF.js chỉ tải khi mở PDF đầu tiên, chạy trong worker, vẽ các trang gần màn hình rồi bỏ đi khi cuộn xa.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Chỗ đặt | Mục trong Cài đặt | Mục riêng ở thanh bên của chat |
| Tab chữ của PDF | Có, để biết AI đọc được gì | Chỉ hiện trang |
| File chưa gửi | Không liệt kê, nhưng tính dung lượng và nói rõ | Liệt kê cả hai |
| Dấu vết trong tin sau khi xoá | Không để lại | Ghi "file đã xoá" |
| Xoá từ khung xem | Không, chỉ ở danh sách | Thêm nút xoá trong mỗi tin nhắn |
