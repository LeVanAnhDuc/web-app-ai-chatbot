# ADR-0021 · Ứng dụng tự thêm đi chung đường với gói, đăng nhập bị ghim vào origin tìm được lúc bắt đầu

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** FR-32 · NFR-SEC-02 · ADR-0017 · ADR-0018

## 1. Bối cảnh

Người dùng dán được địa chỉ MCP bất kỳ. Ứng dụng đó không có gói: không ai xem trước công cụ, và không có
`authOrigins` để biết token được gửi đi đâu. Nó, và mọi thứ metadata của nó dẫn tới, do người ngoài kiểm soát.

## 2. Quyết định

Một hàm (`sourceOf`) đưa một hàng đã cài về cùng một dạng `AppSource`, lấy từ gói hoặc dựng từ hàng; đăng nhập, lượt
chat, duyệt và các trang làm việc trên dạng đó. Chỉ khác ở: origin được phép, quyền mặc định và nhãn. Có đăng nhập
hay không là tự phát hiện, không thêm cột: hàng `needs_auth` hoặc đã có token là có. Origin của đăng nhập được tìm
một lần lúc bắt đầu rồi ghim; về sau không gửi gì ra ngoài danh sách đó. Mọi điều ứng dụng tự khai chỉ để hiển thị.
Chi tiết ở `docs/specs/plugins/design.md` §5.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Đường xử lý riêng cho ứng dụng tự thêm | Hai bản của đăng nhập, duyệt và gọi công cụ; sửa một bản dễ sót bản kia |
| Hỏi người dùng ứng dụng có đăng nhập không | Người dùng thường không biết; server hỏi ứng dụng là ra |
| Theo metadata mới nhất ở mỗi lần làm mới | Ứng dụng đổi máy chủ đăng nhập sau đó sẽ nhận được refresh token |
| Tin `readOnlyHint` để công cụ đọc tự chạy | Lời khai do bên ngoài kiểm soát (như ADR-0017) |

## 4. Hệ quả

**Được:**
- Gói không đổi hành vi; ứng dụng tự thêm có đủ duyệt, quyền và mất kết nối mà không viết lại.
- Token không đi theo ứng dụng khi nó đổi chỗ.

**Mất / phải chấp nhận:**
- Ứng dụng đổi máy chủ đăng nhập hợp lệ thì người dùng phải kết nối lại.
- Công cụ chỉ đọc cũng hỏi cho tới khi người dùng chọn "Tự chạy".

**Điều kiện xem lại quyết định này:** khi cần loại ứng dụng thứ ba, hoặc đăng nhập cần API key hay header riêng.
