# Thuật ngữ

> **Trả lời:** Khái niệm này gọi là gì trong code, và hiện ra sao trên UI?
> **Trạng thái:** 🟡 một phần — có `User`, `Conversation`, `Message`, `Provider`, `Model` (phần 2), danh sách lịch sử chat (phần 3), tìm kiếm, chỉ dẫn riêng, skill, project, tài liệu và so sánh (đợt 2), mức dùng, trần, admin và hạn mức nhà cung cấp, ứng dụng (kết nối, quyền, duyệt, skill của gói, ứng dụng tự thêm)
> **Cập nhật:** 2026-12-31 · commit —
> **Cập nhật khi:** xuất hiện một khái niệm nghiệp vụ mới trong code hoặc UI

<!-- CÁCH ĐIỀN
File này KHOÁ TÊN GỌI. Mục đích: mọi phiên làm việc đặt tên biến / bảng / route
giống nhau, thay vì mỗi lần tự nghĩ ra một tên mới cho cùng một khái niệm.

Chỉ thêm dòng khi khái niệm ĐÃ xuất hiện trong code hoặc UI. Bảng đầy khái niệm
tưởng tượng thì vô dụng.

Đổi trạng thái sang 🟡 ngay khi có dòng thật đầu tiên.
KHÔNG chứa: giải thích nghiệp vụ dài (-> overview.md).
-->

| Thuật ngữ | Định nghĩa một câu | Tên trong code | Tên trên UI (VI) | Tên trên UI (EN) |
| --- | --- | --- | --- | --- |
| User | Người đã đăng ký bằng email + mật khẩu; chủ của các cuộc chat | `User` (bảng Prisma `User`; kiểu `{ id, email }` trong `@ai-chatbot/shared`) | Người dùng (nút và tiêu đề nói "tài khoản", ví dụ "Tạo tài khoản") | — (chưa có bản EN) |
| Conversation | Một chuỗi tin nhắn qua lại giữa một người dùng và AI, thuộc về đúng một tài khoản | `Conversation` (bảng Prisma `Conversation`) | Cuộc chat | — (chưa có bản EN) |
| Message | Một lượt nói trong cuộc chat, của người dùng hoặc của AI; khoá chính `(conversationId, id)` (ADR-0006) | `Message` (bảng Prisma `Message`; `role`, `status`) | Tin nhắn | — (chưa có bản EN) |
| Provider | Bên cung cấp model AI (Gemini, OpenRouter, Groq, Cloudflare Workers AI, Vaaya) | `provider` / `ProviderId` trong `@ai-chatbot/shared` | Nhà cung cấp | — (chưa có bản EN) |
| Model | Một model AI cụ thể của một Provider mà người dùng chọn cho lượt trả lời; id của app ≠ id của nhà cung cấp | `ModelInfo` (shared) · `MODELS` trong `server/src/modules/ai/models.config.ts` (id app như `gemini-flash-lite`) | Model | — (chưa có bản EN) |
| Lịch sử chat | Danh sách các cuộc chat của người dùng ở thanh bên, chia nhóm theo ngày, mới nhất trên cùng, tải thêm khi cuộn | `ConversationSummary` (một dòng: `id`, `title`, `lastMessageAt`) · `ConversationPage` (một trang kèm `nextCursor`) trong `@ai-chatbot/shared` · component `ConversationList` | Lịch sử chat | — (chưa có bản EN) |
| Tìm kiếm | Tìm project theo tên, cuộc chat theo tên hoặc theo nội dung tin nhắn, đủ mọi từ, không cần dấu | module `search` · `SearchHit` (một kết quả, `kind`: `project`, `title` hoặc `message`) · `SearchPage` trong `@ai-chatbot/shared` · cột `nameSearch`, `titleSearch`, `searchText` · component `SearchDialog` | Tìm kiếm (ba nhóm "Project", "Tên cuộc chat", "Trong tin nhắn") | — (chưa có bản EN) |
| Chỉ dẫn riêng | Điều người dùng muốn AI biết và cách muốn AI trả lời; áp dụng cho mọi cuộc chat, trừ project đã tắt | `User.instructions` · `/settings/instructions` · `accountInstructions` trong system prompt | Chỉ dẫn riêng (trong project gọi là "chỉ dẫn chung") | — (chưa có bản EN) |
| Skill | Hướng dẫn viết sẵn, gọi bằng `/tên` cho đúng một tin nhắn | `Skill` (bảng Prisma `Skill`; `name` lưu không có dấu `/`) · bản chép trên tin nhắn: `Message.skillName`, `skillInstructions` (ADR-0008) | Skill | — (chưa có bản EN) |
| Project | Một việc dài hơi, có chỉ dẫn, tài liệu, model mặc định và cuộc chat riêng; một cuộc chat thuộc về một project từ lúc tạo, không chuyển được | `Project` (bảng Prisma `Project`; `Conversation.projectId`) · `ProjectSummary`, `ProjectDetail`, `ProjectRef` trong `@ai-chatbot/shared` | Project | — (chưa có bản EN) |
| Tài liệu | Chữ thuần thuộc một project, gửi toàn bộ cho AI ở mọi lượt trong project đó (ADR-0009) | `ProjectDocument` (bảng Prisma) · `ProjectDocumentInfo` (không có nội dung) | Tài liệu | — (chưa có bản EN) |
| So sánh | Một câu hỏi được hai model trả lời cạnh nhau; người dùng chọn một câu, cuộc chat đi tiếp từ câu đó | `compare` · `Message.compareId` (chung cho hai câu), `Message.picked` (`null` = chưa chọn) · `CompareEvent` trong `@ai-chatbot/shared` · `CompareService` · `useCompare`, `ComparePair` | So sánh 2 model (nút "Chọn câu này") | — (chưa có bản EN) |
| Mức dùng | Số token và lượt hỏi của một tài khoản theo từng model, theo ngày UTC | `UsageDaily` (bảng) · `UsageToday`, `UsageHistory` trong `@ai-chatbot/shared` · `/usage/*` | Mức dùng | — (chưa có bản EN) |
| Model đã tắt | Model admin không cho ai dùng nữa; không có hàng là đang bật (ADR-0033) | `DisabledModel` (bảng) · `ModelSwitch` trong `@ai-chatbot/shared` · `ModelSwitchesService` | Đã tắt (Quản trị / Model) | Off |
| Trần (hạn mức) | Số token tối đa một tài khoản được dùng mỗi ngày cho một model; không có hàng là không giới hạn | `ModelLimit.dailyTokens` · mã lỗi `QUOTA_EXCEEDED` | Trần (trang quản trị) · hạn mức (trong chat) | — (chưa có bản EN) |
| Trần riêng | Trần của một tài khoản cho một model, thay trần mặc định | `UserModelLimit` | Trần riêng | — (chưa có bản EN) |
| Admin | Tài khoản xem và đặt được trần, xem mức dùng của mọi người, cấp / gỡ quyền (ADR-0013) | `User.role` (`UserRole`: `user`, `admin`) · module `admin` · `/admin/*` | Admin (vai trò) · Quản trị (trang) | — (chưa có bản EN) |
| Hạn mức nhà cung cấp | Phần còn lại của key dùng chung ở một nhà cung cấp, do họ báo hoặc server tự đếm (ADR-0014) | `QuotaMetric`, `ProviderQuota` · `ProviderQuotaAdapter` · `ProviderLimit`, `ProviderUsageDaily` | Nhà cung cấp (tab của trang Quản trị) | — (chưa có bản EN) |
| Ứng dụng | Một dịch vụ ngoài kết nối qua MCP, cài vào tài khoản để AI dùng ngay trong chat | `Plugin` · `UserPlugin` (đã cài), `CatalogPlugin` (trong chợ) · module `plugins` · `/plugins` | Ứng dụng | — (chưa có bản EN) |
| Gói | Một thư mục trong `server/marketplace/` mô tả một ứng dụng của chợ (ADR-0017) | `plugin.json` · `catalogId` | Ứng dụng (tab "Khám phá") | — (chưa có bản EN) |
| Skill của gói | Skill đi kèm một gói, dùng được khi đã cài và đang bật ứng dụng | `skills/*.md` · `PluginSkillInfo` · id `<gói>:<tên>` (`PLUGIN_SKILL_ID`) | Skill ("Skill trong gói") | — (chưa có bản EN) |
| Ứng dụng tự thêm | Ứng dụng người dùng thêm bằng địa chỉ MCP, không có gói và chưa được kiểm duyệt (ADR-0021) | `UserPlugin.url` (`catalogId` null) · `ToolStepInfo.custom` · `AppSource` | Tự thêm (nút "Thêm bằng địa chỉ") | — (chưa có bản EN) |
| Công cụ | Một việc mà ứng dụng làm được, AI tự gọi khi trả lời | `PluginToolInfo` · `ToolStepInfo` (một lần dùng trong câu trả lời) · phần `dynamic-tool` trong `Message.parts` | Công cụ | — (chưa có bản EN) |
| Kết nối | Đăng nhập của một tài khoản vào một ứng dụng; hết hiệu lực hoặc bị ngắt thì ứng dụng ở trạng thái cần đăng nhập | `PluginCredential` · `PluginAuthFlow` (một lần đăng nhập đang dở) · `PluginAuthService` · `UserPlugin.status` (`ready`, `needs_auth`) | Đã kết nối · Mất kết nối (nút "Kết nối lại", "Ngắt kết nối") | — (chưa có bản EN) |
| Quyền của công cụ | AI gọi công cụ thì nó chạy, người dùng được hỏi, hay bị chặn | `ToolRule` (`auto`, `ask`, `block`) · bảng `PluginToolRule` | Quyền của công cụ ("Tự chạy", "Hỏi trước", "Chặn") | — (chưa có bản EN) |
| Duyệt | Người dùng cho phép hoặc từ chối các lệnh gọi mà một câu trả lời đang chờ | `MessageStatus.waiting` · `ApprovalRequestBody` · `POST /chat/approvals` · `ApprovalBox` | Khung "<ứng dụng> muốn <việc>" ("Cho phép", "Từ chối") | — (chưa có bản EN) |
| Phiên bản câu trả lời | Trạng thái của một câu trả lời mà người dùng đã thấy, để yêu cầu cũ không áp lên nội dung mới (ADR-0020) | `answerVersion` | — (không hiện) | — |

**Tên bị cấm:** gọi `Plugin` là `Connector`, `Integration` hay `Extension`. Gọi `Conversation` là `Chat`, `Thread` hay `Session` (trong code, route, bảng và UI — `Session` còn dễ lẫn với phiên đăng nhập; "chat" chỉ dùng như động từ/tên tính năng, không làm tên thực thể). Gọi `Message` là `Msg`/`Turn` trong tên công khai. Dùng `Provider`, không dùng `Vendor`/`Company`; dùng `Model`, không dùng `Bot`/`Engine`.
