# File của tôi – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** file của người khác · file chưa gửi · PDF dài hết bộ nhớ · tiêu điểm bàn phím sau khi xoá dòng · dung lượng tính thiếu bản gốc.

- [x] **1. Server** — giữ byte PDF, `format`, danh sách theo trang, chữ, xoá; e2e quyền và ngữ cảnh sau khi xoá.
- [x] **2. Khung xem** — `FileViewer`, `PdfPages`; dùng trong tin nhắn.
- [x] **3. Danh sách** — `FileList` trong Cài đặt; hỏi trước khi xoá.
- [x] **4. Thử thật** — PDF tiếng Việt 30 trang; 375, 768, 1024, 1440; build. Tài liệu.
