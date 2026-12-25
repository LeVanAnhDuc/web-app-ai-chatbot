# ADR-0020 · Yêu cầu làm thay đổi một câu trả lời mang theo phiên bản người dùng đã thấy

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** FR-29 · NFR-REL-02 · ADR-0019

## 1. Bối cảnh

Một câu trả lời đổi nội dung dưới cùng một id: nó chờ duyệt, chạy tiếp, rồi có thể chờ lần nữa, và model có thể dùng lại
id của một lệnh gọi. Chỉ kiểm "câu này đang chờ" thì một lời duyệt đến muộn cho phép cả lệnh chưa ai được xem; một tab cũ
tạo lại hoặc sửa thì xoá mất câu đã làm thêm việc.

## 2. Quyết định

Duyệt, tạo lại và sửa gửi kèm `answerVersion`: số lệnh gọi công cụ của câu trả lời, thêm `?` khi còn lệnh chờ. Client và
server tính bằng cùng một hàm trong `shared`, không thêm cột. Lệch thì từ chối và không ghi gì.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Chỉ dựa vào id tin nhắn và trạng thái `waiting` (ADR-0019) | Lời duyệt cũ khớp với một lần chờ mới |
| Cột phiên bản tăng ở mỗi lần lưu | Client phải được báo số mới sau mỗi lần server lưu giữa stream; thêm cột và migration |

## 4. Hệ quả

**Được:**
- Một lời duyệt chỉ chạy đúng những lệnh người dùng đã nhìn thấy.
- Tab cũ không xoá được việc nó chưa thấy.

**Mất / phải chấp nhận:**
- Tab cũ phải tải lại một lần.
- Phiên bản chỉ đếm lệnh gọi: chữ viết thêm không đổi nó.
- Số đếm có thể trùng khi server không lưu được hết các lệnh mà một tab đã thấy (nợ trong `backlog.md`).

**Điều kiện xem lại quyết định này:** khi câu trả lời có thể mất bớt lệnh gọi một cách bình thường, hoặc khi đã có cột phiên bản vì lý do khác.
