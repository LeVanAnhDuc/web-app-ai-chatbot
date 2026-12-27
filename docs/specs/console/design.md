# Layout riêng cho Quản trị và Cài đặt

Liên quan: FR-38 · FR-39 · FR-24 · US-07 · NFR-PERF-04 · NFR-A11Y-02 · NFR-A11Y-03

## Mục tiêu

Trang Quản trị và Cài đặt dùng hết chiều rộng màn hình, không còn danh sách chat bên trái. Admin nhìn một trang là biết app đang được dùng thế nào.

**Không làm:** xem nội dung chat của người khác, xuất báo cáo, chọn khoảng ngày khác 30 ngày, đếm lỗi của từng model.

## Hành vi

- Thanh bên trái 272px, bằng thanh của trang chat: **Về trang chat** ở trên cùng, tên khu vực, các mục, menu tài khoản ở dưới. Dưới 1024px thanh này nằm trong ngăn kéo; nút về trang chat luôn có ở góc phải thanh trên.
- Quản trị: Tổng quan (mới, mở đầu tiên), Nhà cung cấp, Trần, Người dùng. Trang của một tài khoản thuộc mục Người dùng.
- Cài đặt: Chỉ dẫn riêng, Skill, Mức dùng.
- Đổi mục không tải lại trang: số đang gõ dở ở mục khác vẫn còn. Mỗi mục có địa chỉ riêng (`?tab=`), nút Back của trình duyệt quay lại mục trước.
- **Tổng quan**, 30 ngày: lượt hỏi, token, người dùng hôm nay, dung lượng file; token theo ngày; token theo model; số người dùng mỗi ngày; 5 tài khoản dùng nhiều nhất (bấm để mở).

## Cách làm

- `(app)/layout` giữ phiên đăng nhập và dữ liệu đã tải (`SignedIn`); `(app)/(chat)` dùng `AppShell`, `admin` và `settings` dùng `ConsoleShell`. Đi qua lại không tải lại dữ liệu.
- `GET /admin/stats` cộng từ `UsageDaily` và `Attachment`, thêm index theo ngày. Chỉ có số và email, không có nội dung.
- Biểu đồ vẽ bằng HTML như `UsageChart` có sẵn, không thêm thư viện; mỗi biểu đồ có bảng ẩn cho trình đọc màn hình. Các model cùng nhà cung cấp cùng tông màu nhưng khác sắc độ: gốc, nhạt, đậm.

## Kiểm

Người thường nhận 404; số liệu cộng đúng và không lấy ngày ngoài khoảng; đổi mục giữ số đang gõ; 375, 768, 1024, 1440.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Trang mở đầu của Quản trị | Tổng quan; Nhà cung cấp chuyển sang `?tab=providers` | Giữ Nhà cung cấp là trang đầu |
| Về trang chat | Mở cuộc chat mới (`/`) | Quay lại đúng cuộc chat trước đó: nút Back của trình duyệt làm việc này |
| Top 5 tài khoản | Có, vì admin đã xem được mức dùng của từng người | Chỉ hiện số tổng |
| Độ rộng | Quản trị tối đa 1280px, Cài đặt 1120px | Tràn hết màn hình: dòng quá dài trên màn hình lớn |
