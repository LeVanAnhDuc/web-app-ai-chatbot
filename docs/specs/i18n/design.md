# Giao diện tiếng Anh và tiếng Việt

Liên quan: FR-41 · US-01 · NFR-I18N-01 · NFR-I18N-03 · ADR-0029

## Mục tiêu

Mọi chữ của giao diện có bản tiếng Anh và tiếng Việt, đổi được ở Cài đặt → Giao diện và ở trang đăng nhập.

**Không làm:** dịch nội dung chat, ép AI trả lời theo ngôn ngữ giao diện, thêm ngôn ngữ thứ ba, đưa ngôn ngữ vào địa chỉ trang.

## Hành vi

- Mặc định tiếng Việt. Trang đăng nhập có nút mang tên ngôn ngữ còn lại.
- Đổi có hiệu lực ngay, không mất chữ đang gõ. Lựa chọn giữ trong trình duyệt này.
- Số và ngày theo ngôn ngữ: `4.000` và `24/12`, hoặc `4,000` và `Dec 24`. Ô nhập trần cũng vậy.
- Mô tả và tên công cụ của các ứng dụng có sẵn được dịch, kể cả trong câu trả lời cũ. Ứng dụng tự thêm giữ nguyên chữ của nó.
- Tên lệnh skill (`/notion:tom-tat`) không đổi vì là lệnh.

## Cách làm

Cookie `locale`, server đọc khi dựng trang (ADR-0029). `locales/vi` và `locales/en` cùng cấu trúc; test bắt buộc hai bên có đủ câu và đủ biến. `useFormats()` lo số và ngày.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Lần đầu mở app | Tiếng Việt | Theo ngôn ngữ trình duyệt: người Việt dùng Chrome tiếng Anh sẽ bỗng thấy tiếng Anh |
| Nơi giữ | Từng trình duyệt, như màu nền | Theo tài khoản: trang đăng nhập không biết |
| Chữ của ứng dụng có sẵn | Client tra theo câu tiếng Việt | Sửa API và dữ liệu đã lưu trong câu trả lời cũ |
