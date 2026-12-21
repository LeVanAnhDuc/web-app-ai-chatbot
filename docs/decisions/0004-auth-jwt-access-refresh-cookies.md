# ADR-0004 · Giữ phiên bằng JWT: access token 15 phút + refresh token 30 ngày, cả hai trong cookie httpOnly, chưa lưu refresh token

> **Ngày:** 2026-12-21
> **Trạng thái:** accepted
> **Liên quan:** FR-02 · NFR-SEC-01 · supersedes ADR-0003

## 1. Bối cảnh

ADR-0003 chọn session lưu DB. Người dùng chọn lại JWT access + refresh (muốn học cách làm phổ
biến trong NestJS) và **tạm thời không lưu refresh token**. Phần email + mật khẩu, argon2id,
rate limit của ADR-0003 giữ nguyên — ADR này chỉ thay cách giữ phiên.

## 2. Quyết định

- **Access token:** JWT ký HS256 bằng `JWT_ACCESS_SECRET`, hạn 15 phút, payload `{ sub: userId }`.
  Cookie `access_token`: `httpOnly`, `SameSite=Lax`, `Path=/`, `Secure` ở production.
- **Refresh token:** JWT ký bằng `JWT_REFRESH_SECRET` (khoá **khác**), hạn 30 ngày, payload
  `{ sub, typ: "refresh" }`. Cookie `refresh_token`: như trên nhưng `Path=/api/auth` — chỉ gửi kèm
  request tới `/api/auth/*`.
- `POST /api/auth/refresh`: refresh token hợp lệ + user còn tồn tại → phát **cặp mới** (access
  mới, refresh mới 30 ngày — trượt theo lần dùng).
- Guard chỉ kiểm chữ ký + hạn của access token, không tra DB.
- Đăng xuất: xoá hai cookie.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Session lưu DB (ADR-0003) | Người dùng chọn JWT |
| Refresh token lưu băm trong DB + phát hiện dùng lại | Đúng cách để thu hồi được, nhưng người dùng chọn để sau (backlog §Nợ kỹ thuật) |
| Một JWT dài hạn duy nhất | Lộ một lần là dùng được cả tháng, không có nhịp ngắn để hạn chế |
| Token trong `localStorage` | XSS đọc được |

## 4. Hệ quả

**Được:** request có xác thực không tra DB; đúng mẫu phổ biến của NestJS (`@nestjs/jwt`).

**Mất / phải chấp nhận:**
- **Không thu hồi được token.** Đăng xuất chỉ xoá cookie ở trình duyệt đó; refresh token đã lộ
  vẫn dùng được tới 30 ngày; đổi mật khẩu / xoá tài khoản không đăng xuất các máy khác (xoá
  tài khoản thì refresh thất bại vì user không còn, nhưng access token còn sống tối đa 15 phút).
- Client phải tự refresh khi nhận 401 và xử lý nhiều request cùng refresh một lúc.

**Điều kiện xem lại quyết định này:** trước khi mở app cho người ngoài dùng — lưu refresh token
(băm) để đăng xuất và đổi mật khẩu thu hồi được.
