# ADR-0018 · Token ứng dụng của người dùng mã hoá trong PostgreSQL

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** FR-27 · NFR-SEC-02 · NFR-SEC-04

## 1. Bối cảnh

NFR-SEC-04 chỉ cho secret nằm trong biến môi trường. Token của ứng dụng ngoài thuộc về từng người dùng, sinh ra lúc
chạy và phải dùng được ở lượt chat sau, nên không thể nằm ở đó.

## 2. Quyết định

Token, client đã đăng ký và code verifier mã hoá AES-256-GCM, gắn với id của ứng dụng đã cài, bằng khoá
`CREDENTIALS_KEY` trong `server/.env`. NFR-SEC-04 vẫn đúng cho secret của app, kể cả khoá này. API và log không bao giờ có token.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Lưu token không mã hoá | Lộ bản sao DB là lộ tài khoản ứng dụng của mọi người |
| Để token ở trình duyệt | JavaScript đọc được; không làm mới được khi đổi máy |
| Dịch vụ giữ secret bên ngoài | Thêm hạ tầng trả phí, trong khi app chạy bằng gói miễn phí |

## 4. Hệ quả

**Được:**
- Có bản sao DB mà không có khoá thì không dùng được token.
- Chép token sang hàng của người khác thì giải mã thất bại.

**Mất / phải chấp nhận:**
- Thêm một biến môi trường bắt buộc; mất hoặc đổi khoá thì mọi người phải kết nối lại.
- Ai có cả DB lẫn khoá thì đọc được hết.

**Điều kiện xem lại quyết định này:** khi cần xoay khoá mà không ngắt kết nối, hoặc khi triển khai lên nơi có sẵn dịch vụ giữ secret.
