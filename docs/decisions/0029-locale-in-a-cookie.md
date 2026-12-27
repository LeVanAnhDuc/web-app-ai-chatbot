# ADR-0029: Ngôn ngữ giao diện nằm trong cookie, không nằm trong địa chỉ

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-41 · NFR-I18N-01 · NFR-I18N-03

## Bối cảnh

Giao diện cần tiếng Anh cạnh tiếng Việt. App nằm sau đăng nhập, không có trang nào cần máy tìm kiếm đọc theo từng ngôn ngữ.

## Quyết định

Cookie `locale` (`vi` hoặc `en`), server chọn bộ chữ khi dựng trang. Không có cookie thì tiếng Việt. Đổi ngôn ngữ là ghi cookie rồi `router.refresh()`.

Chữ của ứng dụng có sẵn do server trả bằng tiếng Việt và được lưu cùng câu trả lời; client tra bản dịch theo chính câu đó.

## Các phương án đã cân nhắc

- **`/en/...` trong địa chỉ:** mọi link phải mang tiền tố, link đã gửi cho nhau bị khoá theo ngôn ngữ của người gửi.
- **Lưu theo tài khoản:** trang đăng nhập không biết lựa chọn.
- **Server trả chữ theo ngôn ngữ:** không sửa được nhãn đã lưu trong tin nhắn cũ.

## Hệ quả

- Thêm một câu là thêm ở cả hai thư mục, thiếu thì test báo.
- Thêm ứng dụng có sẵn thì phải thêm bản dịch vào `locales/en/packages.json`, thiếu thì test báo.
