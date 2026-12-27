# Word, Excel: đọc và xem trước

Liên quan: FR-47 · FR-48 · FR-37 · FR-45 · US-02 · US-10 · ADR-0032 · ADR-0031

## Mục tiêu

Gửi file `.docx` và `.xlsx` cho mọi model đọc, và mở file đó ra xem ngay trong app.

**Không làm ở phần này:** sửa hoặc tạo file (phần 7), PowerPoint, file `.doc` và `.xls` cũ, file khoá mật khẩu.

## Hành vi

- Đính kèm như PDF: chọn, dán, kéo thả; tối đa 10 MB, tính vào 200 MB.
- AI nhận:
  - Word: chữ dạng Markdown, giữ tiêu đề, đậm, nghiêng, danh sách có số đúng như Word hiện, bảng. Hình ghi là `[image]`. Bỏ chữ đã xoá khi theo dõi thay đổi và chữ ẩn.
  - Excel: từng trang tính, có tên cột và số dòng, giá trị đúng như Excel hiện, công thức cạnh kết quả. Trang ẩn cũng gửi và được ghi là ẩn.
  - Cắt ở 40.000 ký tự như mọi file, và nói rõ là đã cắt.
- Khung xem, tab "Trang":
  - Word: trang gần giống Word, có đầu trang, chân trang, hình.
  - Excel: bảng ô, đổi trang tính, rê chuột vào ô để thấy công thức. Hiện tối đa 20.000 dòng và 100 cột.
- Tab "Chữ AI đọc được" như PDF.
- File cũ hoặc khoá mật khẩu: nói cách lưu lại thành `.docx`, `.xlsx`.

## Cách làm

- `@ai-chatbot/shared/office`: một lối vào riêng của `shared`, dùng chung cho server và trình duyệt.
- Server đọc trong tiến trình con đã có của PDF (`workers/extract-text.mjs`), cùng giới hạn thời gian, bộ nhớ, hàng đợi.
- Loại file nhận theo nội dung, không theo đuôi.
- Word xem trước bằng `docx-preview`, vẽ vào khung `sandbox` không cho chạy script và không cho tải gì từ mạng.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Đọc file | Tự viết phần đọc trên `fflate`, `xmldom` | `mammoth`, `exceljs`: khi lưu lại ở phần 7 sẽ làm mất biểu đồ, hình |
| Công thức | Gửi cả công thức lẫn kết quả | Chỉ kết quả |
| Trang tính ẩn | Hiện và gửi, ghi rõ là ẩn | Bỏ qua mà không báo |
| Biểu đồ, hình trong Excel | Không hiện, có dòng báo | Vẽ lại |
| Đầu trang, chân trang, chú thích của Word | Người xem thấy, AI không nhận | Gửi cả cho AI |
| Ngày kiểu mặc định của máy | `2026-12-27` để không nhầm ngày với tháng | Theo kiểu Mỹ như Excel lưu |
