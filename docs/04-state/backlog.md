# Đang làm · Việc tiếp theo · Nợ

> **Trả lời:** Đang làm gì, tiếp theo làm gì, và đang nợ những gì?
> **Trạng thái:** 🟡 một phần
> **Cập nhật:** 2026-12-21 · commit —
> **Cập nhật khi:** bắt đầu/kết thúc một việc · brainstorm ra việc mới · cố ý đi đường tắt

<!-- CÁCH ĐIỀN
Mục "Đang làm" là chỗ một phiên làm việc MỚI đọc đầu tiên. Giữ nó ngắn: đang làm
gì, dừng ở bước nào, cái gì đang chặn. Cập nhật nó TRƯỚC KHI DỪNG phiên, không
phải sau.

Mục "Nợ kỹ thuật" chỉ ghi thứ CỐ Ý làm tạm, và ghi NGAY LÚC ĐÓ. Bug thì không
thuộc đây. Việc chưa làm cũng không — đó là mục 2.

KHÔNG chứa: tính năng ngoài phạm vi (-> 01-product/overview.md §Non-Goals).
-->

## Đang làm

**Phần 1 · khung + đăng nhập** (`docs/specs/auth/`) — code xong 10/10 task trên branch `feat/auth`
(FR-01…03 → xong). Còn lại: review cả branch → PR `feat/auth` → `main` → merge. Sau đó **phần 2**
(`docs/specs/chat/`, branch `feat/chat`, tách từ `main` mới) rồi phần 3 (`docs/specs/history/`,
`feat/history`). `design.md` + `plan.md` cả 3 phần đã duyệt (10 + 8 + 4 task); chạy subagent-driven,
mỗi phần một branch, PR + merge vào `main` rồi mới sang phần sau; người dùng cho phép chạy hết
không hỏi lại, báo cáo cuối khi xong. Key dev: Gemini + OpenRouter chép tạm từ Match CV
`server/.env` (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`); Groq + danh mục model đầy đủ thêm cuối chặng.

## Việc tiếp theo

| Việc | Liên quan | Ưu tiên | Vì sao ưu tiên đó |
| --- | --- | --- | --- |
| Phần 2 · chat + chọn model (**kế tiếp**, sau khi phần 1 merge) | FR-04 · FR-05 · FR-06 · FR-07 · FR-11 | cao | Lõi sản phẩm; phần 1 đã xong |
| Phần 3 · lịch sử chat | FR-08 · FR-09 · FR-10 | cao | Hoàn tất bản đầu |
| Người dùng gắn API key riêng | — | sau | Đã hứa trong yêu cầu ban đầu, ngoài bản đầu |
| Ngân sách ngữ cảnh theo từng model (Gemini ~1M token, OpenRouter ~128k) thay cho 24 000 ký tự chung | FR-04 | sau | Người dùng chọn bảo thủ trước; nâng lên thì AI nhớ cuộc chat dài hơn nhưng nhanh hết hạn mức token/phút hơn |
| Nén lịch sử cũ bằng tóm tắt AI khi vượt ngân sách | FR-04 | sau | Giữ ý đầu cuộc chat dài; tốn thêm lượt key mỗi lần tóm tắt |
| Chọn nơi triển khai; client + API chung một site, `COOKIE_DOMAIN`, `trust proxy` | FR-02 · ADR-0004 | trước khi deploy | Cookie token không qua được hai domain khác site — app sẽ đẩy mọi người về trang đăng nhập |

## Nợ kỹ thuật — cố ý làm tạm

| Chỗ nào | Đã đánh đổi gì | Vì sao chấp nhận | Khi nào buộc phải trả |
| --- | --- | --- | --- |
| `GET /conversations/:id` (phần 2) | Trả tối đa 500 tin gần nhất, không phân trang — ngoại lệ với NFR-PERF-01; cuộc chat dài hơn mất tin cũ khi mở lại | `useChat` giữ toàn bộ tin; tải ngược thêm phức tạp mà chưa ai có cuộc chat 500 tin | Khi có người dùng chạm mức 500, hoặc đo thấy tải trang chậm |
| Khoá một-stream-mỗi-cuộc-chat (phần 2) | Khoá trong bộ nhớ tiến trình — chạy nhiều instance server thì không còn đúng | Dev và bản đầu chạy một tiến trình | Trước khi chạy > 1 instance (chuyển sang khoá DB / advisory lock) |
| `server/src/auth` — refresh token | Không lưu refresh token → không thu hồi được: đăng xuất chỉ xoá cookie, token lộ còn dùng được 30 ngày, đổi mật khẩu không đăng xuất máy khác (ADR-0004) | Người dùng chọn làm JWT đơn giản trước | Trước khi mở app cho người ngoài dùng, hoặc khi làm đổi mật khẩu / quên mật khẩu |
| `server/src/app.module.ts` — rate limit (NFR-SEC-03) | Đếm trong bộ nhớ tiến trình, **theo từng route theo từng IP** (register, login, refresh mỗi cái 10 req/phút, không cộng dồn); đứng sau reverse proxy thì mọi người cùng một IP trừ khi gọi `app.set('trust proxy', …)` | Dev và bản đầu chạy một tiến trình, không có proxy | Trước khi deploy sau proxy / chạy > 1 instance (kho đếm dùng chung + `trust proxy`) |
