# ADR-0012 · Đặt trần token mỗi ngày theo từng model cho từng tài khoản, trần mềm, đếm bằng bộ đếm ngày

> **Ngày:** 2026-12-24
> **Trạng thái:** accepted
> **Liên quan:** FR-21 · FR-22 · FR-23 · đảo Non-Goal "không giới hạn số tin nhắn theo người dùng" (2026-12-21)

## 1. Bối cảnh

Mọi tài khoản dùng chung key miễn phí; một tài khoản gửi liên tục làm mọi người hết hạn mức. Người dùng
quyết định bỏ Non-Goal cũ, đặt trần theo token cho từng model và cho mọi người xem mức dùng của mình.

## 2. Quyết định

Bảng `UsageDaily` giữ một hàng cho mỗi tài khoản, model và ngày UTC, cộng dồn nguyên tử sau mỗi lượt. Trước
khi lưu bất cứ gì của một lượt, server so tổng đã dùng với trần (riêng → mặc định → không giới hạn) và trả
`429 QUOTA_EXCEEDED`. Lượt không có số token từ nhà cung cấp (bị dừng, lỗi giữa chừng) được ước tính bằng số ký tự chia 3.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Đếm số tin nhắn | Một câu trong project đầy tài liệu tốn gấp nhiều lần câu thường; người dùng chọn token |
| Nhật ký từng lượt gọi | Kiểm trần phải cộng nhiều hàng, bảng lớn dần; chưa ai cần xem từng lượt |
| Giữ chỗ token trước khi gọi (trần cứng) | Không biết trước câu trả lời dài bao nhiêu; phải hoàn lại khi lỗi hoặc tiến trình chết |
| Không tính lượt bị dừng | Bấm dừng sát lúc xong là dùng miễn phí mãi |
| Ngày theo giờ Việt Nam hoặc cửa sổ trượt 24 giờ | Người dùng chọn mốc UTC |

## 4. Hệ quả

**Được:** kiểm trần chỉ đọc theo khoá chính; xoá cuộc chat không làm giảm mức dùng; hết trần không mất chữ, không xoá tin.

**Mất / phải chấp nhận:**
- Vượt trần được ở lượt cuối, và nhiều hơn nếu gửi song song ở nhiều cuộc chat.
- Số của lượt bị dừng là ước tính, có thể lệch so với nhà cung cấp.
- Không xem lại được từng lượt hay theo cuộc chat; số liệu trước ngày có tính năng này không có.

**Điều kiện xem lại quyết định này:** dùng key trả phí, hoặc thấy có người cố ý gửi song song để vượt trần.

**Bổ sung 2026-12-24 (hệ quả thấy khi chạy thật):** số token đầu ra nhà cung cấp báo gồm cả token suy luận ẩn, nên model có suy luận tốn nhiều hơn hẳn chữ nhìn thấy — trần cho model như vậy phải đặt cao hơn nhiều.
