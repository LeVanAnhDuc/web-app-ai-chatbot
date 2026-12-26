# Artifact – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Cách làm:** `shared` tìm trang trong chữ của câu trả lời; server dùng để dọn ngữ cảnh, client dùng để vẽ thẻ và khung xem.

**Ràng buộc:** chuỗi hiển thị nằm trong `client/src/locales/vi/chat.json`; không thêm bảng, API hay thư viện; vùng bấm 44px.

**Dễ sai:** khối chưa đóng khi đang viết · hai bản giống hệt nhau · ``` nằm trong khối ~~~~ · tin bị sửa/xoá khi khung đang mở · trang dùng `localStorage` hoặc link `#`.

- [x] **1. `shared/src/artifacts.ts`** — `findPages(text): PageBlock[]` (`kind`, `title`, `code`, `closed`, `start`, `end`), `pageKey(page)`. Test: trang, đoạn nhỏ, svg, chưa đóng, lồng khối, title có entity.
- [x] **2. Server: ngữ cảnh** — `buildContext(history, { contextChars, referenceChars })`: trang mới nhất không tính vào ngân sách khi vừa `referenceChars`; bản cũ cùng tên thay bằng ghi chú. Groq `referenceChars: 0`.
- [x] **3. Server: system prompt** — `buildSystemPrompt({ pages: true })`, đứng đầu; e2e kiểm có trong mọi lượt.
- [x] **4. Client: `libs/artifacts.ts`** — `collectArtifacts(messages): Artifact[]` (nhóm theo tên, bỏ bản trùng), `previewDocument(kind, code)` (CSP, bộ nhớ tạm, chặn link).
- [x] **5. Client: thẻ và khung** — `ArtifactContext`, `ArtifactCard`, `ArtifactPanel`, `useArtifacts`; gắn vào `Markdown` và `ChatView`.
- [x] **6. Header `frame-src 'none'`** trong `next.config.ts`; thử trình duyệt thật: script, cách ly, chuyển trang, 375/768/1024/1440.
- [x] **7. Tài liệu** — FR-33, US-09, ADR-0024, bất biến 36, README; review; PR.
