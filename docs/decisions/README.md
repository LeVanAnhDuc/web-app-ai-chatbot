# Quyết định kiến trúc (ADR)

> **Trả lời:** Sáu tháng sau — tại sao lại làm thế này?
> **Cập nhật khi:** chốt một quyết định kỹ thuật. Ghi **ngay trong phiên đó**.

## Mục lục

<!-- BEGIN:auto — bảng giờ cập nhật tay: thêm một ADR thì thêm một dòng ở đây. -->
| ID | Tiêu đề | Ngày | Trạng thái |
| --- | --- | --- | --- |
| [ADR-0001](0001-design-tokens-pine-be-vietnam-pro-provider-rail.md) | Design tokens: nền xám trung tính + xanh pine, Be Vietnam Pro, provider rail làm điểm nhấn | 2026-12-21 | accepted |
| [ADR-0002](0002-stack-nestjs-nextjs-prisma-ai-sdk.md) | NestJS + Next.js trong một pnpm workspace, Prisma + PostgreSQL, AI SDK stream qua SSE | 2026-12-21 | accepted |
| [ADR-0003](0003-auth-email-password-db-session-cookie.md) | Đăng nhập email + mật khẩu tự làm, session lưu DB, token trong cookie httpOnly | 2026-12-21 | superseded by ADR-0004 |
| [ADR-0004](0004-auth-jwt-access-refresh-cookies.md) | Giữ phiên bằng JWT: access 15 phút + refresh 30 ngày trong cookie httpOnly, chưa lưu refresh token | 2026-12-21 | accepted |
| [ADR-0005](0005-csrf-json-only-and-origin-check.md) | Chặn CSRF bằng "chỉ nhận JSON" + kiểm tra header Origin ở mọi request đổi trạng thái | 2026-12-21 | accepted |
| [ADR-0006](0006-message-id-scoped-per-conversation.md) | Khoá chính của Message là (conversationId, id): id tin nhắn chỉ duy nhất trong một cuộc chat | 2026-12-21 | accepted |
| [ADR-0007](0007-search-normalized-columns-trigram.md) | Tìm không dấu bằng cột chữ đã chuẩn hoá do server ghi, index trigram | 2026-12-23 | accepted |
| [ADR-0008](0008-skill-copied-onto-message.md) | Chép tên và nội dung skill vào tin nhắn dùng nó, không lưu tham chiếu | 2026-12-23 | accepted |
| [ADR-0009](0009-project-documents-sent-whole.md) | Gửi toàn bộ tài liệu project trong system prompt, trần 20 000 ký tự, không RAG | 2026-12-23 | accepted |
| [ADR-0010](0010-compare-one-stream-two-answers.md) | So sánh hai model bằng một request, một stream, hai câu trả lời lưu như hai tin | 2026-12-23 | accepted |
| [ADR-0011](0011-message-pages-outside-usechat.md) | Trang tin cũ nằm ngoài `useChat`, màn hình hiện `[...tin cũ, ...tin của useChat]` | 2026-12-23 | accepted |
| [ADR-0012](0012-daily-token-quota-per-model.md) | Đặt trần token mỗi ngày theo từng model cho từng tài khoản, trần mềm, đếm bằng bộ đếm ngày | 2026-12-24 | accepted |
| [ADR-0013](0013-admin-role-read-per-request.md) | Lưu role trong DB, đọc lại ở mỗi request quản trị, không đưa vào JWT | 2026-12-24 | accepted |
| [ADR-0014](0014-provider-quota-adapters.md) | Đọc hạn mức nhà cung cấp qua một lớp adapter, mỗi con số mang theo nguồn của nó | 2026-12-24 | accepted |
| [ADR-0015](0015-server-folders-by-responsibility.md) | Chia `server/src` thành `modules`, `common`, `infrastructure`, `config` | 2026-12-25 | accepted |
| [ADR-0016](0016-client-folders-by-view.md) | Chia `client/src` theo màn hình và theo tầng dùng chung, ESLint chặn import ngược | 2026-12-25 | accepted |
| [ADR-0017](0017-plugins-as-folders-in-repo.md) | Gói ứng dụng là thư mục trong repo | 2026-12-25 | accepted |
| [ADR-0018](0018-user-credentials-encrypted-in-db.md) | Token ứng dụng của người dùng mã hoá trong PostgreSQL | 2026-12-25 | accepted |
| [ADR-0019](0019-tool-approval-state-on-server.md) | Trạng thái duyệt công cụ nằm ở server, câu trả lời chạy tiếp vào cùng tin nhắn | 2026-12-25 | accepted |
| [ADR-0020](0020-answer-version-for-requests-that-change-an-answer.md) | Yêu cầu làm thay đổi một câu trả lời mang theo phiên bản người dùng đã thấy | 2026-12-25 | accepted |
| [ADR-0021](0021-custom-apps-one-source-pinned-origins.md) | Ứng dụng tự thêm đi chung đường với gói, đăng nhập bị ghim vào origin tìm được lúc bắt đầu | 2026-12-25 | accepted |
| [ADR-0022](0022-workers-ai-over-openai-compatible-api.md) | Gọi Cloudflare Workers AI qua API tương thích OpenAI, tắt suy luận, tự đếm hạn mức | 2026-12-26 | accepted |
| [ADR-0023](0023-chat-only-models-groq-vaaya.md) | Nhiều model mỗi nhà cung cấp, model không dùng được công cụ thì gắn nhãn "Chỉ chat" | 2026-12-26 | accepted |
| [ADR-0024](0024-artifacts-from-code-blocks.md) | Artifact nhận diện từ khối code, chạy trong khung cách ly | 2026-12-26 | accepted |
| [ADR-0025](0025-stand-in-models.md) | Model khác trả lời thay khi model đã chọn lỗi trước khi có chữ | 2026-12-26 | accepted |
| [ADR-0026](0026-web-search-exa.md) | Tìm web qua server MCP của Exa, chỉ đọc địa chỉ đã biết | 2026-12-26 | accepted |
| [ADR-0027](0027-attachments-in-postgres.md) | File gửi kèm: lưu trong PostgreSQL, tải lên bằng body thô, server lấy chữ | 2026-12-26 | accepted |
| [ADR-0028](0028-dark-mode-light-dark.md) | Chế độ tối bằng `light-dark()`, lựa chọn nằm trong cookie | 2026-12-27 | accepted |
| [ADR-0029](0029-locale-in-a-cookie.md) | Ngôn ngữ giao diện nằm trong cookie, không nằm trong địa chỉ | 2026-12-27 | accepted |
| [ADR-0030](0030-page-edits-table.md) | Bản trang người dùng sửa nằm trong bảng riêng, không sửa câu trả lời | 2026-12-27 | accepted |
| [ADR-0031](0031-keep-originals.md) | Giữ bản gốc của PDF cạnh phần chữ | 2026-12-27 | accepted |
| [ADR-0032](0032-own-office-reader.md) | Tự đọc file Word và Excel, dùng chung cho server và trình duyệt | 2026-12-27 | accepted |
| [ADR-0033](0033-file-versions-in-place-edits.md) | Sửa file Word, Excel tại chỗ và giữ mọi phiên bản | 2026-12-27 | accepted |
| [ADR-0034](0034-voice-groq-gemini.md) | Giọng nói qua Groq Whisper, giọng đọc của máy rồi tới Gemini | 2026-12-27 | accepted |
| [ADR-0035](0035-share-copy.md) | Link chia sẻ giữ một bản chụp | 2026-12-27 | accepted |
<!-- END:auto -->

Trạng thái: `accepted` · `superseded by ADR-00xx` · `deprecated`

## Cách thêm một ADR

1. Lấy số kế tiếp, tạo `NNNN-<slug-tieng-anh>.md` từ [`_template.md`](_template.md).
   Ví dụ: `0003-dung-prisma-thay-typeorm.md`.
2. Điền. Giữ trong khoảng 15–40 dòng.
3. Thêm một dòng vào bảng trên.

## Ba quy tắc

- **Một quyết định, một file.** File thứ hai bàn cùng chuyện nghĩa là quyết định đầu chưa dứt.
- **Append-only.** ADR đã `accepted` thì **không sửa nội dung**. Đổi ý thì viết ADR mới, ghi `supersedes ADR-0007`, và đổi ADR cũ sang `superseded by`.
- **Ghi ngay khi chốt**, không để cuối phiên. Ngữ cảnh của một phiên dài có thể bị nén trước khi phiên kết thúc, và lúc đó lý do đã mất.

## Khi nào cần ADR

Cần: chọn thư viện/framework/datastore · đổi ranh giới module · chọn cách xử lý một vấn đề mà có ≥ 2 phương án hợp lý · chấp nhận một hạn chế lâu dài.

Không cần: sửa bug · thêm chức năng theo đúng khuôn có sẵn · quyết định có thể đảo trong 10 phút.
