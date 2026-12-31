# Admin bật tắt model

Liên quan: FR-49 · FR-05 · FR-20 · FR-34 · US-07 · ADR-0033 · ADR-0025 · NFR-SEC-01 · NFR-A11Y-02 · NFR-A11Y-03 · NFR-I18N-01

## Mục tiêu

Admin tắt một model thì không tài khoản nào thấy hay dùng được nó nữa; bật lại thì nó trở về. Không phải sửa code, đổi API key hay khởi động lại server.

**Không làm:** tắt theo từng tài khoản, hẹn giờ, tắt cả nhà cung cấp bằng một nút, thêm model từ giao diện, báo cho người đang dùng model đó.

## Hành vi

- Quản trị có mục **Model** (`?tab=models`), giữa Nhà cung cấp và Trần: mọi model trong code, xếp theo nhà cung cấp, mỗi model một công tắc. Gạt là lưu ngay, không hỏi lại. Lưu lỗi thì công tắc giữ như cũ và có thông báo.
- Áp dụng cho mọi tài khoản, kể cả admin khi chat, từ lượt hỏi kế tiếp. Câu trả lời đang chạy được viết nốt.
- Model đã tắt: không có trong danh sách chọn, so sánh, model mặc định của project; không trả lời thay; gọi thẳng API nhận `400 MODEL_UNAVAILABLE`. Câu đang chờ duyệt công cụ của model đó không đi tiếp được, và chưa có gì bị chạy.
- Tab đang mở còn hiện model vừa tắt cho tới khi tải lại. Gửi bằng nó thì báo "Model này hiện không dùng được", chữ đã gõ không mất, và danh sách được tải lại; nút “Gửi bằng model khác” gửi lại đúng câu đó.
- Không tắt được model cuối cùng còn dùng được (`409 LAST_MODEL`).
- Model chưa có API key: hiện "Chưa có API key", không gạt được.
- Dữ liệu cũ giữ nguyên. Câu trả lời cũ vẫn hiện tên và màu của model đã tắt.

## Phương án

| Cách | Đánh đổi | |
| --- | --- | --- |
| A. Bảng riêng, một hàng cho mỗi model đã tắt | Một migration; có hiệu lực ngay; model mới trong code mặc định bật | người dùng duyệt 31.12.2026 |
| B. Thêm cột vào `ModelLimit` | Bỏ trần là xoá hàng, nên trạng thái tắt mất theo | loại |
| C. Biến môi trường | Phải khởi động lại server, admin không tự làm được | loại |

## Cách làm

- `ModelCatalog` giữ nguyên nghĩa "có API key". `ModelSwitchesService` (module `ai`) thêm lớp "admin cho dùng"; mọi đường chọn model cho một lượt đi qua nó.
- `GET /models` trả `models` (chọn được) và `off` (mọi model khác trong code, chỉ để hiện tên).
- `GET /admin/models`, `PUT /admin/models/:modelId` với `{ enabled }`, sau `AccessGuard` và `AdminGuard`.
- Hai admin cùng tắt hai model cuối: lần sau bị từ chối, vì lệnh tắt chạy trong một transaction có khoá bảng.
- Thẻ hạn mức của nhà cung cấp vẫn hiện khi mọi model của họ đã tắt: key vẫn còn.

## Kiểm

Người thường nhận 404; model tắt không chọn, không so sánh, không trả lời thay, không đặt làm mặc định được; model cuối không tắt được, cả khi hai lệnh chạy cùng lúc; câu trả lời cũ giữ tên; 375, 768, 1024, 1440.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Hỏi lại khi tắt | Không, vì bật lại được ngay | Hộp thoại xác nhận |
| Trần của model đã tắt | Vẫn sửa được ở mục Trần | Ẩn đi: bật lại sẽ quên trần cũ |
| Mức dùng của người dùng | Model đã tắt chỉ hiện nếu hôm nay đã dùng | Luôn hiện |
