# Word, Excel: đọc và xem trước – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** file nén nhỏ bung ra rất lớn · công thức dùng chung · số bị cắt đọc thành số khác · style của file lẫn vào app · tên kiểu file dài hơn cột trong database.

- [x] **1. Phần đọc** — `shared/src/office`; test bằng file do Word và Excel thật tạo.
- [x] **2. Server** — `extractText` cho ba loại, giữ bản gốc, mã lỗi, nới cột `mediaType`.
- [x] **3. Khung xem** — `WordPages`, `SheetGrid`.
- [x] **4. Thử thật** — hỏi AI về hai file; 375, 768, 1024, 1440; build. Tài liệu.
