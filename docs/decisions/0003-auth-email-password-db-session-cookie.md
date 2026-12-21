# ADR-0003 · Đăng nhập email + mật khẩu tự làm, session lưu DB, token trong cookie httpOnly

> **Ngày:** 2026-12-21
> **Trạng thái:** superseded by ADR-0004 (chỉ phần giữ phiên; email + mật khẩu, argon2id, rate limit vẫn giữ)
> **Liên quan:** FR-01 · FR-02 · NFR-SEC-01 · NFR-SEC-03 · NFR-DATA-02

## 1. Bối cảnh

Lịch sử chat lưu theo tài khoản nên phải đăng nhập. Workspace có Ducker ID (IdP OIDC) nhưng
chưa app vệ tinh nào dùng nó. Người dùng chọn tự làm email + mật khẩu cho bản đầu.

## 2. Quyết định

NestJS tự quản lý tài khoản: mật khẩu băm bằng **argon2id**. Đăng nhập tạo một **session
token ngẫu nhiên (opaque)**; DB chỉ lưu **hash SHA-256** của token kèm hạn dùng; token gốc
nằm trong cookie `httpOnly`, `SameSite=Lax`, `Secure` ở production, hạn 30 ngày, gia hạn khi
còn dưới một nửa. Đăng xuất xoá bản ghi session và cookie. Endpoint đăng nhập/đăng ký bị
rate limit theo IP.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| JWT không trạng thái trong cookie | Không thu hồi được khi đăng xuất hay bị lộ, trừ khi thêm refresh token + danh sách chặn — phức tạp hơn session DB mà không được gì ở quy mô này |
| Đăng nhập qua Ducker ID (OIDC) | App đầu tiên dùng nó; chạy chatbot phải chạy kèm Ducker ID, lỗi bên đó chặn bên này. Để sau, thêm như một cách đăng nhập nữa |
| Đăng nhập Google | Phải đăng ký OAuth app; người dùng chọn email + mật khẩu |
| Token trong `localStorage` + header `Authorization` | Script độc (XSS) đọc được token; cookie httpOnly thì không |
| bcrypt | argon2id là khuyến nghị hiện hành (OWASP), chịu tấn công GPU tốt hơn |

## 4. Hệ quả

**Được:**
- Đăng xuất có hiệu lực ngay; xoá tài khoản xoá được mọi session.
- DB bị lộ cũng không dùng được token (chỉ có hash).

**Mất / phải chấp nhận:**
- Mỗi request có xác thực tốn một truy vấn session.
- Chưa có quên mật khẩu / xác minh email (cần gửi mail) — để sau.
- Trang đăng ký cho biết email đã có tài khoản (lộ được email nào đã đăng ký); đăng nhập thì không.

**Điều kiện xem lại quyết định này:** khi thêm đăng nhập qua Ducker ID, hoặc khi cần đăng nhập trên nhiều domain.
