# ADR-0011 · Trang tin cũ nằm ngoài `useChat`, màn hình hiện `[...tin cũ, ...tin của useChat]`

> **Ngày:** 2026-12-23
> **Trạng thái:** accepted
> **Liên quan:** FR-13 · FR-14 · NFR-PERF-01 · NFR-REL-02 · ADR-0002 · ADR-0006

## 1. Bối cảnh

Mở một cuộc chat giờ chỉ tải 30 tin mới nhất, cuộn lên mới tải tiếp. Người dùng có thể cuộn lên
trong lúc AI đang trả lời, tức là khi `useChat` đang ghi tin cuối trong danh sách của nó.

## 2. Quyết định

`useChat` chỉ giữ phần cuối cuộc chat (trang đầu tiên và những gì gửi sau đó). Các trang cũ hơn nằm
trong `useOlderMessages` (`client/lib/older-messages.ts`). Danh sách trên màn hình là hai phần nối
nhau. Ngữ cảnh cho AI do server đọc bằng truy vấn riêng (`loadContext`), không phụ thuộc trang nào
đang hiển thị.

Sửa một tin là một `submit` bình thường có thêm `replaceFrom`. Client giữ giá trị này cho tới khi
server nhận request (HTTP 200), nên thử lại sau khi mất mạng luôn an toàn. Kèm theo là `removes`,
id của mọi tin client có sau tin gốc (thử lại vẫn giữ danh sách đầu): server giữ một tin ngoài danh
sách thì từ chối bằng `409 CONVERSATION_CHANGED`, không xoá tin người dùng chưa thấy.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Chèn tin cũ vào đầu danh sách của `useChat` bằng `setMessages` | Đụng với stream đang ghi tin cuối trong cùng danh sách |
| Để TanStack Query giữ mọi trang, `useChat` chỉ giữ tin đang chạy | Phải tự chuyển tin từ bên này sang bên kia lúc stream xong; hai nguồn cho cùng một tin |
| Phân trang theo số thứ tự trang | Tin mới chen vào giữa hai lần tải làm lệch trang; con trỏ theo `seq` thì không |

| Sửa tin chỉ gửi id tin mới nhất client biết | Tab cũ gửi thêm một tin hoặc "Tạo lại" là biết tin mới nhất, dù còn tin chưa thấy ở giữa |

## 4. Hệ quả

**Được:** tải tin cũ và stream không ảnh hưởng nhau; con trỏ mờ mang id cuộc chat nên không dùng nhầm sang cuộc khác.

**Mất / phải chấp nhận:**
- Mọi thao tác trên "cả cuộc chat" (đếm tin phía sau, cắt khi sửa, tìm một tin) phải xét cả hai danh sách.
- Chỗ nào thay danh sách của `useChat` bằng dữ liệu server thì phải `reset` luôn phần tin cũ.
- Danh sách nằm trong component nên Back của trình duyệt dựng lại trang từ dữ liệu cũ của Next: cuộc chat đã ghi trong tab này được đọc lại một lần khi mở lại (`changed-conversations.ts`). Không dùng `router.refresh()` vì ở `/` nó tháo trang đang giữ stream.
- Tự giữ vị trí cuộn khi chèn tin lên đầu (`overflow-anchor: none` + bù theo dòng đầu tiên).

**Điều kiện xem lại quyết định này:** khi AI SDK có sẵn phân trang lịch sử, hoặc khi tin nhắn chuyển từ danh sách sang cây (rẽ nhánh).
