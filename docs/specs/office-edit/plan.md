# Word, Excel: AI và người dùng cùng sửa – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** chèn hàng làm lệch công thức, biểu đồ, ô gộp · hai lần sửa trong một câu trả lời đè nhau · lưu từ bản cũ · file ghi ra Word hoặc Excel không mở được · mất chữ đang gõ khi đóng.

- [x] **1. Phần ghi** — `word-write`, `word-edit`, `excel-edit`, `formula` trong `shared/src/office`; mở kết quả bằng Word và Excel thật.
- [x] **2. Phiên bản** — migration `file_versions`, `saveEdited`, 409 khi không còn là bản mới nhất, dung lượng.
- [x] **3. Công cụ của AI** — `OfficeToolsService`; điều kiện bật, làm lần lượt, báo thứ bị mất.
- [x] **4. Trình sửa** — `WordEditor`, `SheetEditor`, chọn bản, hỏi trước khi lưu và trước khi bỏ, thẻ file trong câu trả lời.
- [x] **5. Thử thật** — AI sửa hai file và tạo một file; sửa tay rồi mở bằng Word, Excel; 375, 768, 1024, 1440; build. Tài liệu.
