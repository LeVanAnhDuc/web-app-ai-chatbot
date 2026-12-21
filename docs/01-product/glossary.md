# Thuật ngữ

> **Trả lời:** Khái niệm này gọi là gì trong code, và hiện ra sao trên UI?
> **Trạng thái:** 🟡 một phần — mới có `User`; chat/cuộc chat thêm khi phần 2–3 vào code
> **Cập nhật:** 2026-12-21 · commit —
> **Cập nhật khi:** xuất hiện một khái niệm nghiệp vụ mới trong code hoặc UI

<!-- CÁCH ĐIỀN
File này KHOÁ TÊN GỌI. Mục đích: mọi phiên làm việc đặt tên biến / bảng / route
giống nhau, thay vì mỗi lần tự nghĩ ra một tên mới cho cùng một khái niệm.

Chỉ thêm dòng khi khái niệm ĐÃ xuất hiện trong code hoặc UI. Bảng đầy khái niệm
tưởng tượng thì vô dụng.

Đổi trạng thái sang 🟡 ngay khi có dòng thật đầu tiên.
KHÔNG chứa: giải thích nghiệp vụ dài (-> overview.md).
-->

| Thuật ngữ | Định nghĩa một câu | Tên trong code | Tên trên UI (VI) | Tên trên UI (EN) |
| --- | --- | --- | --- | --- |
| User | Người đã đăng ký bằng email + mật khẩu; chủ của các cuộc chat | `User` (bảng Prisma `User`; kiểu `{ id, email }` trong `@ai-chatbot/shared`) | Người dùng (nút và tiêu đề nói "tài khoản", ví dụ "Tạo tài khoản") | — (chưa có bản EN) |

**Tên bị cấm:** <!-- TODO: những từ đồng nghĩa đã loại, để không ai dùng lại. Ví dụ: dùng `Task`, không dùng `Todo`/`Item`/`Job`. -->
