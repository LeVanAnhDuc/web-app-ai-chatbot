# ADR-0013 · Lưu role trong DB, đọc lại ở mỗi request quản trị, không đưa vào JWT

> **Ngày:** 2026-12-24
> **Trạng thái:** accepted
> **Liên quan:** FR-23 · FR-24 · NFR-SEC-01 · ADR-0004

## 1. Bối cảnh

Cần system admin, và admin cấp hoặc gỡ quyền người khác ngay trên giao diện. Access token sống 15 phút và không thu hồi được.

## 2. Quyết định

Cột `User.role` (`user` | `admin`). `AdminGuard` chạy sau `AccessGuard`, đọc role từ DB ở mỗi request `/admin/*`, trả `404`
khi không phải admin. Không ai đổi được role của chính mình; lệnh đổi role khoá các hàng admin và kiểm lại người gọi
trong cùng transaction. Admin đầu tiên được cấp bằng lệnh `admin:grant` chạy trên server.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Role trong JWT | Gỡ quyền xong vẫn dùng được tới 15 phút |
| Danh sách email trong biến môi trường | Người dùng muốn cấp quyền trên giao diện; đổi admin phải khởi động lại |
| Người đăng ký đầu tiên là admin | Ai tới trước trên một bản triển khai mới sẽ chiếm quyền |
| Trả `403` | Lộ rằng có trang quản trị; app đã dùng `404` cho mọi thứ không thuộc người gọi |

## 4. Hệ quả

**Được:** gỡ quyền có hiệu lực ngay; luôn còn ít nhất một admin.

**Mất / phải chấp nhận:**
- Thêm một truy vấn theo khoá chính ở mỗi request quản trị.
- Chưa có nhật ký ai đã đổi quyền hay trần.
- App chưa xác minh email: chỉ cấp quyền cho tài khoản biết chắc chủ của nó.

**Điều kiện xem lại quyết định này:** cần nhiều hơn hai vai trò, hoặc cần nhật ký thao tác.
