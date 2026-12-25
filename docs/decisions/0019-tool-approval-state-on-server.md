# ADR-0019 · Trạng thái duyệt công cụ nằm ở server, câu trả lời chạy tiếp vào cùng tin nhắn

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** FR-28 · FR-29 · NFR-REL-02 · NFR-SEC-01

## 1. Bối cảnh

AI SDK kết thúc lượt khi công cụ cần duyệt và chạy tiếp ở request sau. Cách mẫu với `useChat` là client gửi lại
cả lịch sử kèm lời duyệt, tức là client kiểm soát tham số sẽ chạy. Lệnh ghi ở ứng dụng ngoài không hoàn tác được.

## 2. Quyết định

Lưu câu trả lời với trạng thái `waiting` gồm cả lệnh gọi đang chờ. Client chỉ gửi id và đồng ý / từ chối. Trong khoá cuộc
chat, server chuyển "chờ" sang "đang chạy" bằng một lệnh nguyên tử trước khi gọi ứng dụng. Lệnh "đang chạy" mà không có kết
quả là "không rõ", không bao giờ tự chạy lại.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Client gửi lại lịch sử, ký bằng `experimental_toolApprovalSecret` | Chống giả mạo được nhưng không chống chạy hai lần; tính năng còn thử nghiệm |
| Giữ stream mở để chờ | Trái với giới hạn thời gian của một lượt; đóng trang là mất |
| Tự thử lại khi mất kết quả | Có thể ghi hai lần |

## 4. Hệ quả

**Được:**
- Bấm đúp, hai tab hoặc tải lại trang chỉ ghi một lần.
- Đóng trang rồi quay lại vẫn duyệt được.

**Mất / phải chấp nhận:**
- Mất tiến trình đúng lúc đang ghi thì người dùng phải tự xem bên ứng dụng đã xong chưa.
- Câu trả lời đã ghi dữ liệu thì không tạo lại được, để không mất dấu việc đã làm.
- Tin nhắn không còn bất biến sau khi lưu: có trạng thái trung gian mà mọi chỗ đọc tin phải biết.

**Điều kiện xem lại quyết định này:** chạy nhiều hơn một server (khoá cuộc chat hiện nằm trong bộ nhớ), hoặc khi có hàng đợi tác vụ.
