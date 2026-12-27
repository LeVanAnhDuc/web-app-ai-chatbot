# Chia sẻ bằng link – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** kết quả ứng dụng lọt vào link · tin nhắn mới tự lộ ra · link đã tắt còn xem được vì cache · file ngoài link tải được bằng cách đoán `id` · người lạ tắt link của người khác.

- [x] **1. Server** — bảng `Share`, bản chụp (`shared-copy.ts`), route cho chủ và route công khai; e2e cho từng điểm dễ sai.
- [x] **2. Tạo link** — `ShareButton`, `ShareForm`, tab "Link đã chia sẻ".
- [x] **3. Trang xem** — `/s/:token`, `SharedChat`, `SharedPage`; tách `ArtifactView` khỏi phần sửa.
- [x] **4. Thử thật** — tạo, mở bằng trình duyệt không đăng nhập, tải file, tắt; 375, 768, 1024, 1440; build. Tài liệu.
