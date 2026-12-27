# Gửi ảnh và file – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Cách làm:** file tải lên trước và nhận `id`; tin nhắn chỉ mang `id`. `AttachmentsService` kiểm quyền trước khi lưu, rồi thêm chữ và ảnh vào ngữ cảnh ngay trước lúc gọi model.

**Dễ sai:** file của người khác hoặc của tin khác · sửa tin làm mất file được giữ · chữ của file đẩy mất cuộc chat · file dài hơn cả ngân sách · file tự đóng thẻ của nó · PDF làm đứng hoặc làm đầy bộ nhớ server.

- [x] **1. Đọc file** — `readUpload`, `pdfText` + `workers/pdf-text.mjs`; unit test.
- [x] **2. API** — bảng `Attachment`, `POST /attachments`, `GET /attachments/:id/content`, `DELETE /attachments/:id`; e2e `chat-attachments.e2e-spec.ts`.
- [x] **3. Lượt chat** — `attachments` trong `POST /chat` và `/chat/compare`, sửa tin, ngữ cảnh, model thay thế.
- [x] **4. Client** — `useDraftFiles`, `FileChip`, `MessageFiles`, dán và kéo thả, `ModelPicker`; test `ChatView.files.test.tsx`.
- [x] **5. Thử thật** — cả 5 model xem ảnh, một PDF; 375, 768, 1024, 1440.
- [x] **6. Tài liệu** — FR-36, FR-37, ADR-0027, README.
