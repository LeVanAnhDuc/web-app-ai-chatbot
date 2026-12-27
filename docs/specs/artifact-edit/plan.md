# Artifact: thiết bị và sửa code – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** đổi title khi sửa · câu trả lời viết lại sau bản sửa · hai lần lưu cùng lúc ở giới hạn · code có sẵn dấu ``` · bản chưa lưu khi chuyển trang.

- [x] **1. `shared`** — `groupPages(messages, edits)`, `fenced`; test thứ tự, đổi tên, bản mồ côi.
- [x] **2. Server** — bảng, hai endpoint, `withPageEdits`; e2e quyền, giới hạn, prompt.
- [x] **3. Cỡ màn hình** — `DevicePreview`, `libs/devices`.
- [x] **4. Sửa code** — `usePageEdits`, `usePageDrafts`, thanh lưu trong `ArtifactPanel`.
- [x] **5. Thử thật** — AI làm trang, sửa, lưu, AI làm tiếp; 375, 768, 1024, 1440. Tài liệu.
