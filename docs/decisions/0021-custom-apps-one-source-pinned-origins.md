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
một lần lúc bắt đầu rồi ghim; về sau không gửi gì ra ngoài danh sách đó. Địa chỉ thu hồi cũng được ghim lúc đó, còn gói
thì vẫn tra lúc thu hồi. Địa chỉ mới được hỏi danh sách công cụ trước, bị `401` mới đăng nhập. Kết nối lại thì
ngược lại: đăng nhập trước, chỉ hỏi công cụ khi ứng dụng không có đăng nhập. Mọi điều ứng dụng tự khai chỉ để hiển thị.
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
- Token không đi theo ứng dụng khi nó đổi chỗ; đăng nhập bị bỏ vì vậy được thu hồi ở máy chủ cũ.
- Ứng dụng không có đăng nhập mà lỡ trả `401` một lần thì kết nối lại được, giữ quyền đã chỉnh.

**Mất / phải chấp nhận:**
- Ứng dụng đổi máy chủ đăng nhập hợp lệ thì người dùng phải kết nối lại.
- Ứng dụng đã hết lỗi `401` mà có hỗ trợ đăng nhập thì kết nối lại vẫn mời đăng nhập, dù có thể không cần: danh sách công cụ đọc được không chứng tỏ lệnh gọi cũng chạy được.
- Công cụ chỉ đọc cũng hỏi cho tới khi người dùng chọn "Tự chạy".
- Máy chủ đăng nhập không nêu địa chỉ thu hồi thì token không được thu hồi, chỉ có một dòng log `NO_ENDPOINT`.
- Ứng dụng có hơn 40 công cụ sau khi đăng nhập thì không dùng được: token vừa nhận bị bỏ và được thu hồi, ứng dụng vẫn `needs_auth`, và người dùng được biết lý do.
- **Còn rủi ro nhầm máy chủ (mix-up).** Một ứng dụng xấu mà người dùng tự thêm rồi đồng ý đăng nhập có thể nêu trang đăng nhập của một dịch vụ thật nhưng giữ địa chỉ token của chính nó, và nhận được mã đăng nhập của dịch vụ đó. Thư viện chỉ nhận ra khi callback có `iss`. Giảm nhẹ: hộp báo hiện tên miền của trang đăng nhập, mọi địa chỉ tự thêm đều ghi là chưa kiểm duyệt, và trang đồng ý của dịch vụ thật nêu tên app của chúng ta. Chấp nhận, vì nhiều ứng dụng thật có trang đăng nhập khác origin với máy chủ đăng nhập.

**Điều kiện xem lại quyết định này:** khi cần loại ứng dụng thứ ba, hoặc đăng nhập cần API key hay header riêng.
