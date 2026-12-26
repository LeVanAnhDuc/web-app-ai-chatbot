# Tự chuyển model khi lỗi

Liên quan: FR-34 · FR-05 · FR-07 · ADR-0025 · NFR-REL-01 · bất biến 23, 24

## Mục tiêu

Model miễn phí hay quá tải. Người dùng vẫn nhận được câu trả lời mà không phải tự bấm thử lại, và luôn biết model nào đã trả lời.

**Không làm:** chuyển giữa chừng khi đã có chữ, tự đổi model đang chọn, dùng khi so sánh hai model.

## Hành vi

- Model lỗi (`PROVIDER_RATE_LIMITED`, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`) **trước khi có chữ hay lệnh gọi công cụ nào** thì server thử model khác, nhiều nhất 2 model.
- Trên câu trả lời có một dòng: "Gemini 3.5 Flash-Lite đang quá tải nên DeepSeek V4.1 Flash trả lời thay." Dòng này còn sau khi tải lại trang.
- Model đang chọn trong ô chat không đổi.
- Tất cả đều lỗi: hiện lỗi của model người dùng đã chọn, như trước.
- Bật sẵn. Tắt bằng công tắc cuối danh sách model; nhớ theo trình duyệt.
- Không áp dụng cho: so sánh, duyệt công cụ, "Thử lại" để viết tiếp một câu đã chạy công cụ. Hết trần token do admin đặt vẫn báo như cũ.

## Cách làm

- Request `POST /chat` thêm `fallback: true`. Vòng thử nằm trong `AnswerService.send`, trong cùng khoá và cùng stream.
- **Chọn model thay:** theo thứ tự cố định `FALLBACK_ORDER`; bỏ model không có key, đã thử, đã hết trần của người dùng; lượt có công cụ thì bỏ model "Chỉ chat"; ưu tiên nhà cung cấp khác. Model vừa báo quá tải trong 60 giây thì xếp cuối.
- Ngữ cảnh dựng lại theo ngân sách của từng model.
- Còn model để thử thì chờ chữ đầu tiên 20 giây thay vì 30 giây.
- Mỗi lần gọi đều được đếm vào mức dùng của model đó; chỉ lần cuối tính là một lượt.
- Cột mới `Message.fallbackFrom` (id model) và `Message.fallbackCode`.

## Kiểm

Lỗi trước chữ → chuyển; lỗi sau chữ → không; cả ba lỗi → lỗi của model đầu; hết trần → bỏ qua; có công cụ → không chọn "Chỉ chat"; dừng giữa chừng → không thử tiếp; mức dùng của từng model.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Mặc định | Bật | Hỏi trước mỗi lần: lại thành phải bấm |
| Nơi nhớ công tắc | Trình duyệt, giống model đang chọn | Tài khoản: thêm cài đặt trên server |
| Số lần thử thêm | 2, chờ lâu nhất khoảng 70 giây | Thử hết: có thể chờ vài phút |
