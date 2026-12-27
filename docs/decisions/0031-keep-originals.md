# ADR-0031: Giữ bản gốc của PDF cạnh phần chữ

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-44 · FR-45 · ADR-0027

## Bối cảnh

ADR-0027 chỉ giữ chữ của PDF nên không xem lại được trang thật. Người dùng muốn xem lại file đã gửi.

## Quyết định

Thay phần "PDF chỉ giữ chữ" của ADR-0027: cột `content` giữ cả byte gốc, `mediaType` cho biết loại. `stored` là byte gốc cộng byte của chữ. Hạn 200 MB mỗi tài khoản không đổi. AI vẫn chỉ nhận chữ.

Trình duyệt vẽ PDF bằng PDF.js lên canvas. App gửi `frame-src 'none'` (ADR-0024) nên không nhúng được trình xem PDF của trình duyệt.

## Các phương án đã cân nhắc

- **Mở `frame-src` cho PDF:** nới một chặn đang bảo vệ artifact.
- **Server đổi trang thành ảnh:** tốn máy chủ, và phải mở file lạ thêm một lần nữa.
- **Kho file riêng (S3):** chưa chốt nơi triển khai; ADR-0027 đã nêu điều kiện xem lại.

## Hệ quả

- Database lớn nhanh hơn: một PDF chiếm tới 10 MB thay vì tối đa 40.000 ký tự.
- PDF gửi trước bản này chỉ còn chữ.
- Mọi truy vấn danh sách không được chọn cột `content`.
- PDF có ảnh JPEG 2000 hoặc phông CJK không nhúng có thể thiếu phần đó: chưa kèm các file phụ của PDF.js.
