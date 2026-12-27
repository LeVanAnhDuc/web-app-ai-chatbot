# Chế độ tối

Liên quan: FR-40 · US-01 · NFR-A11Y-01 · ADR-0001 · ADR-0028

## Mục tiêu

Người dùng chọn Sáng, Tối hoặc Theo máy trong Cài đặt → Giao diện. Mọi màn hình đổi theo ngay, kể cả trang đăng nhập.

**Không làm:** đổi màu chủ đạo, hẹn giờ, đồng bộ lựa chọn giữa các máy.

## Hành vi

- Chưa chọn gì thì theo máy.
- Lựa chọn giữ trong trình duyệt này (cookie, 1 năm), có hiệu lực ngay, không cần Lưu. Mở lại trang không chớp màu sáng.
- Trang web AI viết (khung Xem trước) luôn hiện trên nền trắng như trang web thật.

## Màu

Mỗi màu có hai giá trị trong `MASTER.md`. Chữ trên nền đạt ít nhất 4,5:1, viền ô nhập 3:1. Màu nhà cung cấp cho nền tối được chọn riêng. Với người mù màu, xanh Gemini và tím OpenRouter vẫn gần nhau (ở nền sáng cũng vậy), nên tên model luôn đi kèm màu.

## Cách làm

`light-dark()` của CSS và `color-scheme`; server đọc cookie để đặt `data-theme` trên `<html>` (ADR-0028).

## Kiểm

Cookie lạ thì theo máy; chat có code và bảng, quản trị, cài đặt, đăng nhập ở chế độ tối.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Mặc định | Theo máy | Luôn sáng như trước |
| Nơi giữ lựa chọn | Từng trình duyệt | Theo tài khoản: điện thoại và máy tính buộc phải giống nhau |
| Trang đầu của Cài đặt | Giao diện; Chỉ dẫn riêng chuyển sang `?tab=instructions` | Giữ Chỉ dẫn riêng là trang đầu |
