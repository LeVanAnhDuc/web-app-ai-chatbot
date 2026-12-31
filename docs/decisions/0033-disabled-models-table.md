# ADR-0033 · Model bị tắt nằm trong bảng riêng, một lớp trên danh mục theo key

> **Ngày:** 2026-12-31
> **Trạng thái:** accepted
> **Liên quan:** FR-49 · FR-34 · ADR-0012 · ADR-0023 · ADR-0025

## 1. Bối cảnh

Model nào có API key thì mọi người thấy. Admin cần tắt một model cho mọi tài khoản mà không sửa code, bỏ key hay khởi động lại server.

## 2. Quyết định

Bảng `DisabledModel` có một hàng cho mỗi model đã tắt; không có hàng là đang bật. `ModelSwitchesService` trong module `ai` lọc `ModelCatalog` theo bảng này, đọc ở mỗi lượt. Chat, so sánh, duyệt công cụ, trả lời thay, model mặc định của project và mức dùng hỏi service này. `ModelCatalog` vẫn chỉ biết về key, nên thẻ hạn mức không mất khi model bị tắt. Lệnh tắt khoá bảng và từ chối model cuối cùng còn dùng được.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Thêm cột vào `ModelLimit` | Bỏ trần là xoá hàng, trạng thái tắt mất theo |
| Biến môi trường | Phải khởi động lại server, admin không tự làm được |
| Giữ danh sách tắt trong bộ nhớ | Nhiều tiến trình server thì mỗi nơi một kiểu |
| Lọc ngay trong `ModelCatalog` | Hạn mức key cần cả model đã tắt |

## 4. Hệ quả

**Được:** có hiệu lực từ lượt kế tiếp; model mới trong code mặc định bật; tên model cũ vẫn hiện ở câu trả lời cũ (`GET /models` trả thêm `off`).

**Mất / phải chấp nhận:**
- Mỗi lượt thêm một truy vấn nhỏ.
- Tab đang mở chỉ biết khi tải lại hoặc khi gửi bị từ chối.
- Code mới gọi thẳng `ModelCatalog` để chọn model sẽ bỏ qua công tắc (bất biến 40).

**Điều kiện xem lại quyết định này:** cần tắt model theo từng tài khoản hoặc nhóm.
