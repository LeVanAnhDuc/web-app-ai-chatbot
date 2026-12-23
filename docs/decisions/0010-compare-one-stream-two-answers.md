# ADR-0010 · So sánh hai model bằng một request, một stream, hai câu trả lời lưu như hai tin

> **Ngày:** 2026-12-23
> **Trạng thái:** accepted
> **Liên quan:** FR-20 · FR-05 · FR-14 · NFR-REL-02 · ADR-0002 · ADR-0006 · ADR-0011

## 1. Bối cảnh

Một câu hỏi cần hai câu trả lời chạy cùng lúc, và người dùng chọn một câu để chat tiếp. Mỗi cuộc
chat chỉ có một khoá và một lượt trả lời đang chạy; `useChat` chỉ ghi được một câu trả lời một lúc.

## 2. Quyết định

`POST /chat/compare` nhận một câu hỏi và hai model, giữ khoá của cuộc chat một lần và gửi cả hai câu
trong một SSE stream với sự kiện riêng (`CompareEvent`: `start`, `delta`, `end`, `done`, ghi rõ
`side`). Lỗi trước khi stream là JSON như `POST /chat`. Hai câu lưu thành hai hàng `Message` cùng
`compareId`, `picked = null`, trong một transaction, trước khi gửi `done`. Chọn một câu là một lệnh
`UPDATE` có điều kiện đặt `picked` cho cả hai. Câu chưa chọn không vào ngữ cảnh, không vào tìm kiếm.
Client giữ hai câu ngoài `useChat` (`useCompare`) khi đang chạy, xong mới đưa vào danh sách tin.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Hai `POST /chat` song song | Khoá một-stream-mỗi-cuộc-chat chặn request thứ hai; câu hỏi có nguy cơ lưu hai lần |
| Hai `useChat` trên một màn hình | Hai nguồn cho cùng một lịch sử; vẫn cần nhiều request |
| Trộn hai câu vào UI message stream của AI SDK | Định dạng đó mô tả một tin trả lời; tách ra phức tạp hơn bốn loại sự kiện tự đặt |
| Chỉ lưu câu được chọn | Đóng trang trước khi chọn là mất cả hai, và không xem lại được câu kia |
| Bảng riêng cho lượt so sánh | Phân trang, sửa tin, xoá đều phải xét thêm một nguồn; hai cột trên `Message` là đủ |

## 4. Hệ quả

**Được:** dừng, khoá, lưu và lỗi dùng chung đường của `POST /chat`; tải lại trang vẫn chọn được.

**Mất / phải chấp nhận:**
- Mọi truy vấn hỏi "tin cuối" hoặc nạp ngữ cảnh phải bỏ câu chưa được chọn (bất biến 22).
- Một cặp không bị cắt đôi giữa hai trang, nên một trang có thể dài hơn `limit` một tin.
- Cuộc chat đang chờ chọn từ chối tin mới bằng `409 COMPARE_PENDING`; sửa một tin cũ thì vẫn được.
- Cả hai câu không có gì để chọn thì không lưu câu nào: câu hỏi còn đó, hỏi lại được.
- Một lượt so sánh tốn hai lượt hạn mức miễn phí.

**Điều kiện xem lại quyết định này:** so sánh nhiều hơn hai model, hoặc cho đổi câu đã chọn.
