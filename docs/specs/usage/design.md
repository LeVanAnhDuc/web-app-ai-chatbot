# Mức dùng, trần token và trang quản trị

Liên quan: US-06 · US-07 · FR-21…FR-25 · NFR-PERF-01…04 · NFR-SEC-01 · NFR-SEC-02 · NFR-A11Y-01…05 · NFR-I18N-01…03 · NFR-REL-01 · NFR-REL-03 · ADR-0012 · ADR-0013 · ADR-0014

## 1. Ý định

Key AI miễn phí dùng chung cho mọi tài khoản. Người dùng cần biết mình đã dùng bao nhiêu và còn bao
nhiêu; admin cần chặn một tài khoản đốt hết key và thấy key còn lại bao nhiêu ở nhà cung cấp.

Người dùng đã duyệt mockup 6 màn hình (v6, 2026-12-24) và chọn: trần theo **token**, **từng model**,
**mỗi ngày UTC**; admin đặt trần mặc định và trần riêng từng người; role trong DB, admin cấp quyền trên
UI; bộ đếm theo ngày; số liệu nhà cung cấp qua adapter.

**Không làm đợt này:** thống kê theo cuộc chat hoặc project · xuất dữ liệu · cảnh báo qua email · trần theo
tháng · khoá tài khoản · nhật ký thao tác của admin · trần riêng "không giới hạn" khi mặc định có trần (đặt số lớn thay thế).

**Thất bại dù chạy được**
- Bấm dừng ngay trước khi câu trả lời xong thì không bị tính token.
- Hết trần mà tin đang sửa đã bị xoá, hoặc câu hỏi mất chữ.
- Người dùng thường gọi được API quản trị, hoặc admin vừa bị gỡ quyền vẫn gọi được.
- Hệ thống không còn admin nào.
- Số "còn lại" của nhà cung cấp hiện như số thật trong khi là số tự đếm hoặc số cũ.
- Xoá cuộc chat làm mức dùng giảm.

## 2. Dữ liệu

Một migration, chỉ thêm. Mọi `userId` xoá theo `User` (`Cascade`).

| Bảng / cột | Nội dung |
| --- | --- |
| `User.role` | enum `UserRole { user, admin }`, mặc định `user` |
| `UsageDaily` | `userId`, `modelId`, `day date` (ngày UTC), `inputTokens bigint`, `outputTokens bigint`, `turns int`; khoá `(userId, day, modelId)` |
| `ModelLimit` | `modelId` (khoá), `dailyTokens int`. Không có hàng = không giới hạn |
| `UserModelLimit` | `userId`, `modelId`, `dailyTokens int`; khoá `(userId, modelId)`. Không có hàng = theo mặc định |
| `ProviderUsageDaily` | `modelId`, `day date` (ngày theo múi giờ của nhà cung cấp), `requests int`, `tokens bigint`; khoá `(modelId, day)` |
| `ProviderLimit` | `modelId` (khoá), `requestsPerDay int?`, `tokensPerDay int?` — trần của key, admin nhập tay |
| Index | GIN trigram trên `User.email` cho ô tìm (NFR-PERF-04; `pg_trgm` đã có) |

- Trần là số nguyên từ 0 đến 1 000 000 000. `0` = khoá model đó.
- Cột `date` luôn ghi từ chuỗi `YYYY-MM-DD` tính trong code; không dùng `now()` của Postgres (backlog: lỗi múi giờ của adapter).

## 3. Đếm token

Mỗi lần gọi model xong (kể cả từng bên của so sánh) ghi đúng một lần, **trước** khi client nhận tín hiệu kết thúc:

| Kết thúc | Ghi cho người dùng | Ghi cho nhà cung cấp |
| --- | --- | --- |
| Có `usage` từ nhà cung cấp | Số đó, 1 lượt | Số đó, 1 request |
| Dừng, quá hạn hoặc lỗi, **đã có chữ** | Ước tính, 1 lượt | Ước tính, 1 request |
| Dừng trước khi có chữ | Ước tính phần đầu vào, 1 lượt | Như bên trái |
| Lỗi hoặc quá hạn, chưa có chữ | Không ghi | 1 request, 0 token; riêng 429 không ghi |

- Ước tính = `ceil(số code point / 3)`, riêng đầu vào (system prompt + mọi tin) và đầu ra. Tiếng Việt tốn nhiều token hơn tiếng Anh, nên chia 3 thay vì 4.
- `day` lấy lúc bắt đầu lượt, để kiểm và ghi rơi vào cùng một ngày.
- Cộng dồn bằng một câu `INSERT … ON CONFLICT DO UPDATE` nguyên tử. Ghi hỏng thì log mã lỗi, không làm hỏng câu trả lời.
- So sánh tính một lượt cho mỗi model.

## 4. Chặn khi hết trần

- Trần áp dụng = trần riêng, không có thì trần mặc định, không có nữa thì không giới hạn. Admin cũng bị tính.
- `đã dùng >= trần` → `429 QUOTA_EXCEEDED`, kiểm **trước khi** lưu, sửa hay xoá bất kỳ tin nào, ngay sau khi xác định model. Thân lỗi có `modelIds` là các model đã hết.
- So sánh: một trong hai model hết trần là từ chối cả lượt.
- Trần **mềm**: lượt đang chạy luôn chạy hết, và vài lượt gửi song song có thể cùng vượt (ADR-0012).

## 5. API

Mọi route sau `AccessGuard`. `/admin/*` thêm `AdminGuard`, đọc role từ DB ở mỗi request; không phải admin → `404 NOT_FOUND`.

| Route | Trả về |
| --- | --- |
| `GET /usage/today` | `resetsAt`, và mỗi model đang dùng được hoặc đã dùng hôm nay: `used`, `limit`, `turns` |
| `GET /usage/history` | 30 ngày UTC gần nhất, ngày trống có mặt với giá trị rỗng |
| `GET /admin/providers` | Mỗi nhà cung cấp có key một thẻ |
| `PUT /admin/provider-limits/:modelId` | Đặt / bỏ trần của key |
| `GET`, `PUT /admin/limits` | Trần mặc định từng model, và số tài khoản có trần riêng |
| `GET /admin/users?q&page&size` | `items`, `total`; `size` là 25, 50 hoặc 100; xếp theo email |
| `GET /admin/users/:id` | Tài khoản, mức dùng hôm nay, trần riêng, 30 ngày |
| `PUT /admin/users/:id/limits` | Đặt / bỏ trần riêng |
| `PUT /admin/users/:id/role` | Cấp / gỡ quyền |

- `PublicUser` có thêm `role`.
- Danh sách người dùng phân trang theo số trang, khác các danh sách dùng con trỏ: admin cần nhảy trang và thấy tổng số. Trang vượt quá cuối thì `items` rỗng, client đưa về trang cuối.
- Đổi role: tự đổi role của mình → `409 OWN_ROLE`. Lệnh khoá các hàng admin và kiểm lại người gọi còn là admin trong cùng transaction, nên hai admin gỡ nhau cùng lúc thì chỉ một lệnh thành công.
- Admin đầu tiên: `pnpm --filter @ai-chatbot/server admin:grant <email>`.

## 6. Adapter hạn mức nhà cung cấp

Lớp trừu tượng `ProviderQuotaAdapter`: `provider`, `read(now)` trả `QuotaMetric[]`, và `onResponse(headers)` tuỳ chọn. Màn hình chỉ
biết `QuotaMetric` (`kind`, `window`, `modelId?`, `used`, `limit`, `source`, `observedAt`, `resetsAt`, `editable`). Thêm nhà cung cấp = thêm một lớp con.

| Nhà cung cấp | Nguồn | Reset |
| --- | --- | --- |
| OpenRouter | `GET /api/v1/key` → `free_model_daily_requests`; hạn 5 giây, giữ kết quả 30 giây | 00:00 UTC |
| Groq | Header `x-ratelimit-*-requests` (ngày) và `-tokens` (phút) của lượt gọi gần nhất, giữ trong bộ nhớ | Theo header |
| Gemini | `ProviderUsageDaily` so với `ProviderLimit` | 00:00 giờ Pacific |

- Một nhà cung cấp lỗi chỉ hỏng thẻ của nó (`status: unavailable`). Số của lần đọc cũ có `resetsAt` đã qua thì không hiện nữa.
- Groq chưa có model nào trong danh mục, nên thẻ luôn ở trạng thái "chưa có số liệu" cho tới khi thêm model.
- Lỗi của adapter không bao giờ log hay trả về key hoặc thân phản hồi.

## 7. Giao diện

Theo mockup đã duyệt; màu, chữ và khoảng cách từ `MASTER.md`.

- **Cài đặt → Mức dùng** (`?tab=usage`): thanh token hôm nay từng model; biểu đồ cột 30 ngày xếp chồng theo model, màu theo nhà cung cấp. Biểu đồ là SVG/CSS tự viết, không thêm thư viện. Chạm hoặc phím mũi tên chọn một ngày; có bảng ẩn cho trình đọc màn hình.
- **Chat**: khung lỗi `QUOTA_EXCEEDED` có "Gửi bằng model khác", không có "Thử lại". Bộ chọn model ghi số còn lại khi có trần, "Đã hết hôm nay" khi hết; vẫn chọn được. Khi so sánh, toast nói rõ model nào hết và câu hỏi trở về ô chat (như `MODEL_UNAVAILABLE` hiện nay). Khi sửa tin, ô sửa mở lại với chữ còn nguyên, kèm toast.
- **`/admin`** (`?tab=limits|users`), **`/admin/users/[id]`**: người không phải admin thấy trang 404. Mục "Quản trị" chỉ hiện trong menu của admin.
- **Bảng người dùng**: cao vừa khung hình, chỉ thân bảng cuộn, tiêu đề cột đứng yên; thanh phân trang một dòng luôn thấy ở đáy. `q`, `page`, `size` nằm trong URL; đổi `q` hoặc `size` về trang 1.
- Giờ reset hiện theo múi giờ của trình duyệt (Việt Nam: 07:00). Ngày của biểu đồ là ngày UTC, có ghi chú.
- Cấp / gỡ quyền có hộp xác nhận; không có nút này trên tài khoản của chính mình.

## 8. Kiểm thử

Unit: ước tính token, ngày theo múi giờ (cả lúc đổi giờ mùa ở Pacific), từng adapter với `fetch` giả. e2e: từng dòng của bảng ở §3, §4 và quyền ở §5.
Client: từng trạng thái của §7. Không test nào gọi nhà cung cấp thật.
