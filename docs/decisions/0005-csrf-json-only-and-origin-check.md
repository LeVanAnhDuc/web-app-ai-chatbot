# ADR-0005 · Chặn CSRF bằng "chỉ nhận JSON" + kiểm tra header Origin ở mọi request đổi trạng thái

> **Ngày:** 2026-12-21
> **Trạng thái:** accepted
> **Liên quan:** FR-01 · FR-02 · NFR-SEC-01 · ADR-0004

## 1. Bối cảnh

Phiên nằm trong cookie (ADR-0004) nên trình duyệt tự gửi cookie đi. Rủi ro đáng kể nhất cho một
API đăng nhập là **login CSRF**: trang lạ dựng một `<form method="POST">` trỏ tới
`/api/auth/login` với tài khoản của kẻ tấn công, nạn nhân bị đăng nhập vào tài khoản đó mà không
biết. `SameSite=Lax` một mình không đủ: nó không chặn request cùng *site* từ subdomain khác, và
còn các ca biên với POST cấp cao nhất.

## 2. Quyết định

Middleware `requestGuard` chạy **trước mọi body parser**, áp cho `POST/PATCH/PUT/DELETE`:

- Nếu header `Origin` **có mặt** thì phải bằng đúng `CLIENT_ORIGIN` (so chuỗi nguyên văn), nếu
  không → `403 FORBIDDEN_ORIGIN`. Không có `Origin` (curl, gọi từ server Next) thì cho qua.
- Request có body chỉ được nhận khi `Content-Type: application/json`, nếu không →
  `400 VALIDATION_FAILED`. Form HTML cross-site chỉ gửi được urlencoded / multipart / text/plain
  nên không bao giờ tới được bộ parse.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Chỉ dựa vào `SameSite=Lax` | Không phủ subdomain cùng site và các ca biên POST cấp cao nhất |
| CSRF token (đồng bộ hoá hoặc double-submit) | Thêm cookie/endpoint/trạng thái cho một API chỉ nhận JSON; hai lớp ở trên đã đủ cho bản đầu |
| Chỉ bắt header tuỳ chỉnh (`X-Requested-With`) | Chỉ có tác dụng khi CORS chặn preflight đúng; không kiểm tra nguồn gốc nên yếu hơn kiểm tra Origin |

## 4. Hệ quả

**Được:** form cross-site không chạm được route nào; không cần token hay trạng thái phụ ở client.

**Mất / phải chấp nhận:**
- `CLIENT_ORIGIN` phải khớp **chính xác** origin của trình duyệt (scheme + host + port, không dấu
  `/` cuối), nếu không mọi POST từ trình duyệt bị 403.
- Request không có `Origin` (kẻ tấn công không phải trình duyệt) không bị chặn ở lớp này — lớp
  này chỉ bảo vệ trước tấn công qua trình duyệt của nạn nhân.
- Chỉ một origin client; thêm origin thứ hai (ví dụ app di động web view) cần sửa lại.

**Điều kiện xem lại quyết định này:** khi cần nhiều origin client, hoặc khi API nhận body không
phải JSON (upload tệp).
