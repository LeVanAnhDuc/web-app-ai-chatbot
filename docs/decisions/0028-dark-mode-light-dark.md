# ADR-0028: Chế độ tối bằng `light-dark()`, lựa chọn nằm trong cookie

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-40 · ADR-0001

## Bối cảnh

Cần ba lựa chọn Sáng, Tối, Theo máy, không chớp màu khi tải trang. Mọi màu đã là biến CSS trong `globals.css`.

## Quyết định

Mỗi biến màu là `light-dark(sáng, tối)`. `<html data-theme>` chỉ đổi `color-scheme`; không có `data-theme` hoặc `system` thì trình duyệt theo máy. Lựa chọn nằm trong cookie `theme`, server đọc khi dựng trang.

## Các phương án đã cân nhắc

- **Lớp `.dark` và thư viện `next-themes`:** phải chạy script trước khi vẽ trang, và viết danh sách màu hai lần (cho `.dark` và cho theo máy).
- **Lưu theo tài khoản:** trang đăng nhập không biết lựa chọn, và mọi máy buộc phải giống nhau.

## Hệ quả

- Component không cần viết gì cho chế độ tối, miễn là chỉ dùng token.
- Cần trình duyệt từ giữa năm 2024 (Chrome 123, Safari 17.5, Firefox 120).
- Mọi trang đọc cookie nên không còn trang tĩnh.
