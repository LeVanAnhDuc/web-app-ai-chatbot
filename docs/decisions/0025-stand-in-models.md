# ADR-0025 · Model khác trả lời thay khi model đã chọn lỗi trước khi có chữ

> **Ngày:** 2026-12-26
> **Trạng thái:** accepted
> **Liên quan:** FR-34 · FR-05 · FR-07 · NFR-REL-01 · ADR-0012 · ADR-0023

## 1. Bối cảnh

Model miễn phí hay báo 429 hoặc 503. Người dùng phải tự bấm "Gửi bằng model khác" (FR-07) dù app có 11 model.

## 2. Quyết định

- Server thử nhiều nhất 2 model khác trong cùng request, cùng khoá và cùng stream, chỉ khi model trước lỗi **trước khi có chữ hoặc lệnh gọi công cụ**.
- Thứ tự: `FALLBACK_ORDER` trong `models.config.ts`; model vừa lỗi trong 60 giây xếp sau, rồi tới nhà cung cấp đã có trong hàng. Model đã hết trần của người dùng, và model "Chỉ chat" khi lượt có công cụ, bị loại.
- Còn model để thử thì mỗi model có 20 giây cho chữ đầu tiên, thay vì 30.
- Câu trả lời ghi `modelId` là model đã viết, `fallbackFrom` và `fallbackCode` là model được chọn và lý do. Trình duyệt biết qua metadata của stream.
- Client phải xin bằng `fallback: true`; mặc định bật, tắt được trong danh sách model.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Client tự gửi lại bằng model khác | Mỗi lần là một request mới: phải mở khoá, và câu lỗi đã được lưu |
| Chuyển cả khi đã có chữ | Hai model viết chung một câu, hoặc chữ đang đọc bị xoá |
| Đổi luôn model đang chọn | Người dùng mất lựa chọn vì một lần quá tải |

## 4. Hệ quả

**Được:** phần lớn lỗi quá tải không còn tới người dùng.

**Mất / phải chấp nhận:**
- Nội dung chat có thể đi tới nhà cung cấp người dùng không chọn. Dòng thông báo nói rõ là model nào.
- Khi cả ba đều im lặng thì chờ tới khoảng 70 giây mới thấy lỗi.
- Danh sách model vừa lỗi nằm trong bộ nhớ của một tiến trình.

**Điều kiện xem lại quyết định này:** chạy nhiều tiến trình server; có model trả phí.
