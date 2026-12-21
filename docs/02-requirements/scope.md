# Danh mục chức năng

> **Trả lời:** Hệ thống có những chức năng nào, mỗi cái đang ở trạng thái gì?
> **Trạng thái:** 🟡 một phần — FR-01…07 và FR-11 xong (phần 1–2), FR-08…10 chưa (phần 3)
> **Cập nhật:** 2026-12-21 · commit —
> **Cập nhật khi:** brainstorm ra chức năng mới (cấp FR mới) · một FR chuyển trạng thái

<!-- CÁCH ĐIỀN
Chỉ LIỆT KÊ. Một dòng một chức năng, tên ngắn. Cách làm thuộc tài liệu thiết kế
của feature, không thuộc đây.

ID cấp tăng dần, không tái dùng, không xoá. Bỏ một chức năng thì đổi trạng thái
thành (bỏ) và giữ số — vì commit và test cũ vẫn tham chiếu ID đó.

Trạng thái: chưa · đang · xong · (bỏ)

KHÔNG chứa: cách hiện thực, ngưỡng phi chức năng (-> nfr.md), lý do chọn giải pháp
(-> decisions/).
-->

Bản đầu chia 3 phần, làm lần lượt: **1 · khung + đăng nhập** (FR-01…03) → **2 · chat** (FR-04…07, FR-11) → **3 · lịch sử** (FR-08…10).

| ID | Chức năng | Thuộc luồng | Trạng thái |
| --- | --- | --- | --- |
| FR-01 | Đăng ký bằng email + mật khẩu | US-01 | xong |
| FR-02 | Đăng nhập, đăng xuất, giữ phiên đăng nhập | US-01 | xong |
| FR-03 | Khung app sau đăng nhập: thanh bên / ngăn kéo, trang chỉ vào được khi đã đăng nhập | US-01 | xong |
| FR-04 | Chat với AI, câu trả lời chạy dần, hiển thị markdown + code | US-02 | xong |
| FR-05 | Chọn nhà cung cấp / model, đổi giữa cuộc chat | US-02 | xong |
| FR-06 | Dừng câu trả lời đang chạy, tạo lại câu trả lời | US-02 | xong |
| FR-07 | Báo lỗi nhà cung cấp (hết hạn mức, quá thời gian, mất mạng) kèm thử lại / gửi bằng model khác | US-02 | xong |
| FR-08 | Lưu cuộc chat theo tài khoản, liệt kê theo ngày, mở lại | US-03 | chưa |
| FR-09 | Tự đặt tên cuộc chat từ tin nhắn đầu, đổi tên | US-03 | chưa |
| FR-10 | Xoá cuộc chat, có xác nhận | US-03 | chưa |
| FR-11 | Gợi ý câu hỏi ở cuộc chat mới | US-02 | xong |
