# Đợt 2 · Tìm kiếm, tin nhắn, chỉ dẫn + skill, project, so sánh

Liên quan: US-02 · US-03 · US-04 · US-05 · FR-12…FR-20 · NFR-PERF-01 · NFR-PERF-04 · NFR-SEC-01 · NFR-A11Y-01…05 · NFR-I18N-01 · NFR-REL-01…03 · NFR-DATA-01 · ADR-0001 · ADR-0006

Một spec chung cho 5 nhóm theo yêu cầu người dùng (2026-12-23). Mỗi nhóm có plan, branch và PR riêng.

## 1. Ý định

Bản đầu đã chat và lưu lịch sử được. Đợt này để người dùng **tìm lại**, **sửa câu hỏi**, **dạy AI cách
trả lời**, **tách việc theo project** và **so hai model** trên cùng một câu hỏi. Trải nghiệm lấy ý từ
Claude chat, theo lời người dùng.

| Nhóm | Chức năng | Phụ thuộc |
| --- | --- | --- |
| **A · Tìm kiếm + thanh bên** | FR-12 tìm theo tên cuộc chat và nội dung tin nhắn · thanh cuộn mảnh | — |
| **B · Tin nhắn** | FR-13 tải tin cũ khi cuộn lên, mở đúng tin từ kết quả tìm kiếm · FR-14 sửa tin rồi hỏi lại | — |
| **C · Chỉ dẫn + skill** | FR-15 chỉ dẫn riêng · FR-16 quản lý skill · FR-17 gọi skill bằng `/` · ô chat mới · menu tài khoản | — |
| **D · Project** | FR-18 project có cấu hình và cuộc chat riêng · FR-19 tài liệu project | A, B, C đã merge |
| **E · So sánh** | FR-20 một câu hỏi, hai model, chọn một | B, C đã merge |

Đợt 1 = A, B, C chạy song song, merge theo thứ tự A → B → C. Đợt 2 = D, E song song, merge D → E.
Nhánh merge sau tự rebase lên `origin/main` và chạy lại toàn bộ test trước khi merge.

## 2. Mục tiêu · không làm · thất bại dù chạy được

**Không làm đợt này:** rẽ nhánh khi sửa tin · chuyển cuộc chat có sẵn vào project · PDF/Word · tài liệu lấy theo
ngữ nghĩa (RAG) · skill riêng của project, chia sẻ skill, skill chạy code · nhiều hơn một skill mỗi tin · so
nhiều hơn 2 model · tìm trong tài liệu, chỉ dẫn, skill · bộ lọc tìm kiếm theo ngày/model/project · quota theo người dùng (Non-Goal).

**Thất bại dù chạy được**
- Thấy hoặc dùng được project, skill, tài liệu, kết quả tìm kiếm của người khác bằng cách đổi id.
- Chỉ dẫn hay tài liệu của project này lọt vào cuộc chat của project khác hoặc cuộc chat ngoài project.
- Chỉ dẫn của skill còn áp dụng cho các tin sau tin đã gọi nó.
- Tải tin cũ làm màn hình nhảy khỏi chỗ đang đọc.
- Sửa tin mà tin cũ vẫn nằm trong ngữ cảnh gửi cho AI, hoặc hiện lại sau khi tải lại trang.
- Câu không được chọn khi so sánh vẫn được gửi cho AI ở lượt sau.
- Gõ "cau hinh react" không ra "Cấu hình ESLint cho React".
- Project đã tắt chỉ dẫn chung mà AI vẫn nhận chỉ dẫn chung.

## 3. Phương án đã cân nhắc

| Điểm | Chọn | Loại |
| --- | --- | --- |
| Tìm không dấu | Cột chữ đã chuẩn hoá do server ghi + index trigram (`pg_trgm`) — cùng một hàm cho dữ liệu và từ khoá | Full-text search: không có cấu hình tiếng Việt, không khớp một phần từ · extension `unaccent`: hàm không immutable, phải bọc mới index được |
| Trang tin cũ ở client | Giữ **ngoài** `useChat`, hiển thị `[...tin cũ, ...tin của useChat]` | Chèn vào `useChat`: đụng với stream đang ghi tin cuối |
| Cách khớp khi tìm | Đủ mọi từ, thứ tự bất kỳ, trong cùng một tên hoặc một tin | Cụm chữ liền nhau: người dùng thường chỉ nhớ vài từ khoá |
| Sửa tin | Xoá tin gốc và mọi tin sau, thêm tin mới (người dùng đã duyệt) | Rẽ nhánh như Claude: đổi `Message` từ danh sách sang cây |
| Skill trên tin nhắn | Chép tên + hướng dẫn vào tin lúc gửi | Chỉ giữ `skillId`: sửa/xoá skill xong thì "Tạo lại" ra kết quả khác hoặc hỏng |
| Tài liệu project | Chữ thuần, gửi toàn bộ trong system prompt, trần 20 000 ký tự | RAG: thêm embedding + vector store cho lượng chữ vẫn vừa ngữ cảnh |
| Truyền hai câu so sánh | Một request, một luồng SSE có nhãn bên trái/phải | Hai `POST /chat` song song: khoá mỗi-cuộc-chat-một-stream chặn cái thứ hai, và phải tự đồng bộ hai kết quả · nhét hai câu vào một tin `useChat`: sai mô hình dữ liệu |

## 4. Dữ liệu

Migration chỉ thêm, mỗi nhóm một migration riêng.

| Nhóm | Thay đổi |
| --- | --- |
| A | extension `pg_trgm` · `Conversation.titleSearch text not null default ''` · `Message.searchText text not null default ''` · index GIN trigram trên hai cột · điền lại dữ liệu cũ ngay trong migration |
| C | `User.instructions text not null default ''` · bảng `Skill(id uuid, userId, name varchar(32), description varchar(120), instructions text, createdAt, updatedAt)`, duy nhất `(userId, name)` · `Message.skillName varchar(32)?`, `Message.skillInstructions text?` |
| D | bảng `Project(id uuid, userId, name varchar(100), description varchar(200), instructions text, useAccountInstructions boolean not null default true, defaultModelId?, nameSearch text, createdAt, updatedAt)` index `(userId, updatedAt desc, id)` · bảng `ProjectDocument(id uuid, projectId, name varchar(120), content text, charCount int, createdAt)` index `(projectId, createdAt, id)` · `Conversation.projectId?` · index danh sách thành `(userId, projectId, lastMessageAt desc, id desc)` |
| E | `Message.compareId uuid?`, `Message.picked boolean?` |

- Mọi quan hệ xoá theo chủ (`Cascade`): xoá tài khoản mất tất cả; xoá project mất tài liệu **và cuộc chat** trong đó.
- `compareId` khác null + `picked` null = đang chờ chọn. `picked = false` = câu không được chọn: vẫn lưu để xem, **không bao giờ** vào ngữ cảnh, tìm kiếm hay "tin cuối".
- Độ dài tính bằng code point, sau khi bỏ U+0000 và trim; dùng chung hằng số trong `shared`.
- Giới hạn: chỉ dẫn riêng 2 000 · chỉ dẫn project 2 000 · hướng dẫn skill 4 000 · tổng tài liệu mỗi project 20 000 ký tự và 20 tài liệu · 50 skill và 50 project mỗi tài khoản. Vượt số lượng → `409 LIMIT_REACHED`.
- PII mới (nội dung chỉ dẫn, skill, project, tài liệu, `searchText`) → thêm vào bảng NFR-DATA-01.

## 5. System prompt (C dựng, D nối thêm)

Hàm thuần `buildSystemPrompt` trong module `chat`. Phần nào trống thì bỏ; tất cả trống thì không gửi system
prompt, giữ đúng hành vi hiện tại. Thứ tự:

1. Chỉ dẫn riêng của tài khoản (UI trong project gọi là "chỉ dẫn chung"); bỏ qua khi project có `useAccountInstructions = false`.
2. Chỉ dẫn của project, kèm câu "nếu mâu thuẫn với chỉ dẫn chung thì theo chỉ dẫn này".
3. Tài liệu project, mỗi tài liệu có tên và ranh giới rõ; ghi rõ đây là tài liệu tham khảo.
4. Hướng dẫn của skill, **chỉ** khi tin đang trả lời có skill; ưu tiên cao nhất.

Đọc cấu hình mới nhất ở mỗi lượt. Không log nội dung (NFR-SEC-02).

System prompt **không** tính vào ngân sách lịch sử 24 000 ký tự. Trường hợp xấu nhất khoảng 52 000 ký tự một lượt (28 000 cấu hình +
24 000 lịch sử), so sánh thì gửi hai lần. Chấp nhận vì trần 20 000 ký tự tài liệu đã được duyệt và chỉ project đầy tài liệu mới chạm
mức này; hết hạn mức thì hiện khung lỗi như đang có. Chưa đo hạn mức thật của key. D ghi dòng này vào `backlog.md` §Nợ kỹ thuật.

## 6. API

Tất cả cần đăng nhập; lấy `userId` từ token; không thuộc người gọi → `404`. Giữ mã lỗi và dạng lỗi hiện có.

### A
`GET /search?q=&cursor=&limit=` → `{ items: SearchHit[], nextCursor }`, mặc định 20, tối đa 100.

`SearchHit` = `{ kind: 'project', id, name, matches, conversationCount }` (D thêm) | `{ kind: 'title', id, title, matches, lastMessageAt }` |
`{ kind: 'message', id, title, lastMessageAt, messageId, role, snippet, matches }`. `matches: [start, end][]` tính trên chữ gốc có dấu.
- `q` trim, gộp khoảng trắng, 2–100 ký tự, tối đa 8 từ. Khớp khi có **đủ mọi từ**, thứ tự bất kỳ, khớp được một phần từ, không phân biệt hoa thường và dấu; `%`, `_`, `\` là chữ thường. Với tin nhắn, mọi từ phải nằm trong cùng một tin.
- Một danh sách phẳng sắp theo nhóm project → tên → tin nhắn, trong nhóm mới nhất trước; con trỏ mang cả nhóm. Client vẽ tiêu đề nhóm theo `kind`.
- Mỗi cuộc chat tối đa một dòng: đã khớp tên thì không lặp ở nhóm tin nhắn; nhóm tin nhắn lấy tin mới nhất có khớp. `snippet` khoảng 120 ký tự, ưu tiên đoạn chứa nhiều từ nhất.
- Chuẩn hoá: NFD, bỏ dấu, `đ→d`, chữ thường. Đổi tên cuộc chat hoặc project phải ghi lại cột chuẩn hoá.

### B
- `GET /conversations/:id` trả 30 tin mới nhất + `olderCursor: string | null`.
- `GET /conversations/:id/messages?cursor=&limit=` → `{ messages, olderCursor }`, cũ → mới trong trang, mặc định 30, tối đa 100. Con trỏ mờ theo `seq`.
- `GET /conversations/:id?around=<messageId>` trả một đoạn liền mạch từ 10 tin trước tin đó tới tin mới nhất, tối đa 500 tin (ngoại lệ NFR-PERF-01, ghi vào `backlog.md`). Tin không còn hoặc xa hơn mức đó → trả trang mới nhất như thường, client báo "Không mở được đúng tin này".
- Ngữ cảnh cho AI đọc bằng truy vấn riêng, không phụ thuộc trang đang hiển thị.
- `POST /chat` thêm `replaceFrom?: string` (chỉ với `submit-message`, tin gốc phải là của người dùng). Trong khoá của cuộc chat, một transaction: xoá tin gốc và mọi tin sau, thêm tin mới với id mới. Gửi lại cùng id mới khi tin gốc đã mất → coi như thử lại bình thường (NFR-REL-02). Cả hai đều không có → `404`. Tên cuộc chat giữ nguyên.
- `replaceFrom` bắt buộc đi kèm `removes: string[]`: id của mọi tin client có sau tin gốc, đã xác nhận hay chưa (tối đa 10 000; thân JSON tối đa 512kb). Trong khoá, khi tin gốc còn mà server có một tin phía sau không nằm trong danh sách → không xoá gì, `409 CONVERSATION_CHANGED`. Id server không có thì bỏ qua. Ngoại lệ: **một** câu trả lời bị dừng hoặc lỗi nằm ngay sau tin gốc hoặc sau một tin người dùng có trong danh sách (client có thể chưa kịp nhận id của nó). Tin gốc đã mất thì không so, để lần gửi lại không thành xung đột.

### C
- `GET` / `PUT /settings/instructions` `{ instructions }`.
- `GET /skills` (tối đa 50, trả hết, theo tên) · `POST /skills` · `PATCH /skills/:id` · `DELETE /skills/:id`. Tên `^[a-z0-9-]{1,32}$` (lưu không có `/`), trùng → `409` với `fields.name = NAME_TAKEN`; mô tả 1–120; hướng dẫn 1–4 000.
- `POST /chat` thêm `skillId?`. Skill không còn → `400` với `fields.skillId = SKILL_NOT_FOUND`, chưa lưu gì. Tin người dùng trả về có `metadata.skillName`; không trả `skillInstructions`.
- "Tạo lại" và "sửa tin" dùng lại bản chép skill của tin gốc.

### D
- `GET /projects` (phân trang con trỏ, kèm số cuộc chat và tài liệu, không N+1) · `POST` · `GET /projects/:id` (kèm danh sách tài liệu, không kèm nội dung) · `PATCH` · `DELETE`.
- `POST /projects/:id/documents` `{ name, content }` · `DELETE /projects/:id/documents/:docId`. Kiểm tổng ký tự trong transaction có khoá dòng project; vượt → `400` với `fields.content = DOCUMENTS_TOO_LONG`.
- `GET /conversations` chỉ trả cuộc chat ngoài project; `?projectId=` trả của project đó. Tìm kiếm trả cuộc chat của cả hai và thêm nhóm project theo tên; cuộc chat thuộc project kèm `project: { id, name }`.
- `POST /chat` thêm `projectId?`, chỉ dùng khi tạo cuộc chat mới; sau đó cuộc chat giữ project trong DB và server bỏ qua giá trị client gửi. `GET /conversations/:id` trả thêm `project`.
- Gửi tin trong project cũng cập nhật `Project.updatedAt`.

### E
- `POST /chat/compare` giống `POST /chat` nhưng `modelIds: [string, string]` khác nhau. Dùng chung khoá, thời hạn, lưu tin, system prompt. Trả SSE, mỗi sự kiện một JSON: `start { compareId, sides: [{ messageId, modelId }] }` · `delta { side, text }` · `end { side, status, errorCode? }` · `done`. Lưu cả hai câu trong một transaction **trước** `done`.
- Một bên lỗi không dừng bên kia. Ngắt kết nối = dừng cả hai, giữ phần đã nhận.
- **Câu chọn được** = có chữ và `status` là `complete` hoặc `stopped`. Câu lỗi không chọn được dù đã có một phần chữ (ngữ cảnh vốn bỏ tin lỗi). `pick` một câu như vậy → `400`.
- Có ít nhất một câu chọn được → lưu cả hai, chờ chọn; chỉ còn một câu vẫn phải bấm chọn. Không có câu nào → **không lưu câu nào**, tin người dùng coi như chưa được trả lời. "Thử lại" gửi lại đúng id tin đó với cùng hai model.
- Tải lại trang mà tin cuối là tin người dùng chưa có trả lời → hiện "Chưa có câu trả lời" + "Thử lại" bằng model đang chọn.
- `POST /conversations/:id/compare/:compareId/pick` `{ messageId }` → `200`. Chọn lại đúng câu cũ → `200`; chọn câu khác sau khi đã chọn → `409`.
- Đang chờ chọn mà gửi tin mới hoặc "tạo lại" → `409 COMPARE_PENDING`; nút tạo lại ẩn trong lúc này. Sửa một tin cũ thì được, vì nhóm chờ bị xoá theo.
- "Tạo lại" trên câu đã chọn thay **cả nhóm** bằng một câu bình thường. Trang tin cũ không cắt đôi một nhóm.

## 7. Giao diện

Đã duyệt mockup 21 màn: `.superpowers/brainstorm/1701-1798035083/content/wave2-v6.html` (bản checkout chính,
không commit). Mục này đủ để làm khi không có mockup. Màu, chữ, khoảng cách theo `MASTER.md`.

**Thanh bên (A, C, D).** Thứ tự dòng: Cuộc chat mới · Tìm kiếm (A) · Project (D). Thanh cuộn của danh sách rộng 6px,
sát mép phải trong khe 8px, không đè lên dòng; áp dụng cả trong ngăn kéo.

**Menu tài khoản (C).** Cả dòng avatar + email + mũi tên là một nút, mở menu lên trên: email · Cài đặt · đường kẻ ·
Đăng xuất. Giữ cách xử lý lỗi đăng xuất hiện có.

**Ô chat (C) — thay bố cục trong `MASTER.md` §Composer, mọi cỡ màn hình.**
- Trong khung viền, một hàng: nút `+` tròn 44px bên trái · ô chữ · nút gửi bên phải. Ô chữ cao dần tới 8 dòng, hai nút neo đáy.
- Nút gửi **chỉ hiện khi có chữ**. Khi đang trả lời, chỗ đó là nút dừng.
- Chọn model nằm **dưới** khung, canh phải. Trên điện thoại không còn ở thanh trên; thanh trên hiện tên cuộc chat.
- Menu `+`: "So sánh 2 model" (E thêm) · "Dùng skill" (mở menu skill, không mất chữ đang gõ).

**Menu skill (C).** Mở khi `/` là ký tự đầu của ô chữ. Gõ tiếp để lọc theo tên; ↑ ↓ chọn, Enter/Tab nhận, Esc đóng; cuối
danh sách là "Tạo skill mới". Không khớp skill nào thì gửi như chữ thường. Chọn xong skill thành nhãn đầu ô, Backspace ở
đầu ô để bỏ. Vẫn bắt buộc có chữ mới gửi được. Tin đã gửi hiện nhãn trong bong bóng.

**Cài đặt (C)** `/settings`, hai tab: Chỉ dẫn riêng (ô chữ, đếm ký tự, nút "Lưu chỉ dẫn") · Skill (danh sách, sửa, xoá có xác
nhận, hộp tạo/sửa ba ô). Rời trang khi chưa lưu thì hỏi lại.

**Tìm kiếm (A).** Hộp thoại 720×560 giữa màn, dưới 700px phủ kín. Chưa gõ: "Gần đây" lấy 8 cuộc chat đầu. Gõ: chờ 250ms,
bỏ kết quả của từ khoá cũ, chữ khớp in đậm, cuộn để tải thêm. Kết quả chia nhóm "Project" · "Tên cuộc chat" · "Trong tin nhắn" (dòng trích ghi "Bạn:" hoặc "AI:"). Bấm project → trang project; bấm tên → mở cuối cuộc chat; bấm tin nhắn → `/c/<id>?m=<messageId>`. ↑ ↓ Enter Esc; tập trung quay lại nút đã mở. Có trạng
thái đang tải, lỗi + "Thử lại", "Không tìm thấy cuộc chat nào có “…”".

**Tin nhắn (B).** Mở `/c/<id>?m=<messageId>` thì cuộn tới tin đó, viền màu chính khoảng 2 giây (không chuyển động khi `prefers-reduced-motion`), đưa tập trung tới tin, rồi bỏ `m` khỏi URL. Tự tải khi còn cách đầu khoảng 400px, giữ nguyên chỗ đang đọc; lỗi thì "Không tải được tin cũ hơn" + "Thử lại".
Dưới tin người dùng: sao chép, sửa (hiện khi rê chuột/tập trung, luôn hiện ở màn cảm ứng). Khung sửa thay bong bóng: "N tin
phía sau sẽ bị xoá và hỏi lại." · Huỷ · Gửi lại; tin phía sau mờ đi. N lấy số tin thật phía sau; không có tin sau thì bỏ câu này. Esc
huỷ; Enter gửi, Shift+Enter xuống dòng. Khoá nút sửa khi đang trả lời. Dùng model đang chọn.
Khung sửa mở ra thì cuộn vừa đủ để thấy trọn; gửi xong tập trung chuyển về ô chat. Cuộc chat đã thay đổi ở nơi khác → tải bản đang lưu, báo "Cuộc chat này đã thay đổi ở nơi khác. Đang hiện bản mới nhất.", chữ vừa gõ trở lại khung sửa, hoặc vào ô chat nếu tin đó không còn. Tin gõ sau một lần sửa chưa xác nhận mà lần sửa đó đã được lưu → tải lại rồi tự gửi tin đó.

**Project (D).** `/projects`: lưới thẻ, "Tạo project" (hộp thoại tên + mô tả), trạng thái trống. `/projects/[id]`: tên, mô tả, ô chat, danh sách
cuộc chat (tải dần, menu ⋯ như thanh bên); cột phải 320px ở ≥1024px, xếp xuống dưới ở cỡ nhỏ hơn: Chỉ dẫn · Tài liệu (thanh đo
ký tự) · Model mặc định. Menu ⋯: Đổi tên và mô tả · Xoá project, hộp xác nhận nói rõ số cuộc chat và tài liệu sẽ mất.
- Khung Chỉ dẫn có phần "Dùng cả chỉ dẫn chung" với công tắc, mặc định bật. Bật: trích 3 dòng chỉ dẫn chung + "Xem và sửa trong Cài đặt". Tắt: "Đang tắt. AI chỉ theo chỉ dẫn của project này." Tài khoản chưa có chỉ dẫn chung: "Bạn chưa có chỉ dẫn chung" + nút viết, không có công tắc. Chữ dưới ô ở Cài đặt: "Áp dụng cho mọi cuộc chat, trừ project đã tắt." (trước khi có D: "Áp dụng cho mọi cuộc chat, với mọi model.").
- Gửi từ trang project mở cuộc chat ngay tại chỗ và đổi URL thành `/c/<id>` mà không ngắt stream. Khác với `/` (thay mục lịch sử hiện tại), trang project **thêm** một mục lịch sử, nên nút quay lại của trình duyệt đưa về trang project với ô chat trống.
- Trong cuộc chat, thanh trên là `<project> / <tên cuộc chat>`, tên project là liên kết. Dòng "Project" ở thanh bên được chọn.
- Cuộc chat mới trong project bắt đầu bằng model mặc định của project. Mở lại cuộc chat cũ trong project thì dùng model của câu trả lời cuối; model đó không còn thì lần lượt lùi về mặc định của project, rồi lựa chọn chung. Suy ra từ dữ liệu có sẵn, không lưu thêm gì. Đổi model trong project không đổi lựa chọn chung.
- Thêm tài liệu: file `.txt`/`.md` đọc ở trình duyệt thành chữ (UTF-8, sai mã thì báo lỗi), điền vào ô nội dung để xem trước khi thêm.

**So sánh (E).** Hai cột từ 700px, xếp dọc ở cỡ nhỏ hơn; cột chat rộng tối đa 960px ở lượt đang so. Hai bộ chọn model dưới khung kèm ✕ để tắt;
điện thoại rút gọn tên. Hai câu chạy cùng lúc, mỗi bên có vạch màu, tên model, "Chọn câu này" (bấm được khi cả hai đã xong; bên lỗi hiện khung lỗi thay cho nút). Trong lúc chờ chọn: ô chat khoá với
chữ "Chọn một câu trả lời để chat tiếp". Chọn xong: câu kia thu thành "Xem câu của <model>", chế độ so sánh **tự tắt**, model của câu đã chọn thành
model đang dùng. Chỉ còn một model khả dụng thì mục "So sánh" mờ và nói lý do.

## 8. Kiểm thử

Server chạy trên DB thật như các phần trước; nhà cung cấp AI luôn giả lập. Mỗi nhóm bắt buộc có test chéo người dùng cho **mọi** endpoint mới, và một test cho mỗi dòng "thất bại dù chạy được" (§2) thuộc nhóm đó.

- **A:** có dấu/không dấu/`đ`; đủ từ sai thứ tự; các từ nằm ở hai tin khác nhau thì không khớp; không lặp cuộc chat giữa hai nhóm; `%` và `_`; phân trang không trùng khi có cuộc chat mới chen vào; vị trí khớp đúng trên chữ có dấu, kể cả dạng tổ hợp; dữ liệu cũ sau migration tìm ra được.
- **B:** `around` với tin đầu, tin giữa, tin đã xoá, tin của người khác; 65 tin → 30/30/5 không trùng, không sót; sửa tin giữa cuộc chat; gửi lại sau khi mất mạng; sửa tin của AI → `400`; gửi khi đang bận hoặc khi có tin client chưa thấy → `409` và không xoá gì; chữ đã gõ không bao giờ mất; Back của trình duyệt không hiện lại tin đã xoá.
- **C:** `buildSystemPrompt` đủ tổ hợp; tin sau tin có skill không mang hướng dẫn; sửa/xoá skill rồi "Tạo lại" vẫn dùng bản chép; bàn phím menu `/`; bộ gõ tiếng Việt không làm Enter chọn nhầm.
- **D:** công tắc chỉ dẫn chung tắt/bật; ngữ cảnh hai project không lẫn; hai tài liệu thêm đồng thời không vượt trần; xoá project mất đúng dữ liệu của nó; danh sách ngoài không có cuộc chat trong project.
- **E:** lỗi một bên, lỗi cả hai, dừng giữa chừng; chờ chọn rồi tải lại trang; câu không chọn không vào ngữ cảnh; tạo lại sau khi chọn.
- **Nhìn app thật** ở 375 / 768 / 1024 / 1440 cho mỗi nhóm trước khi mở PR.

## 9. Cách làm

- Worktree `.worktrees/<nhóm>/`, branch `feat/search`, `feat/messages`, `feat/skills`, `feat/projects`, `feat/compare`. Plan: `docs/specs/wave-2/plan-<a…e>.md`.
- Mỗi worktree dùng **DB dev, DB test và cổng riêng**: ba nhánh có migration khác nhau trên cùng một DB sẽ làm Prisma đòi reset. Không đụng DB `aichatbot` của người dùng cho tới khi merge.
- Mỗi PR: test, lint, type-check, build xanh → review bằng subagent độc lập → tự merge. Người dùng đã đồng ý không dừng ở từng commit.
- Mỗi PR tự cập nhật phần của mình: `scope.md`, `glossary.md`, `architecture.md`, `nfr.md`, `backlog.md`, `MASTER.md`, README, và ADR. Số ADR giữ trước: 0007 tìm kiếm (A) · 0008 skill chép vào tin (C) · 0009 tài liệu project gửi toàn bộ (D) · 0010 so sánh (E) · 0011 trang tin cũ ngoài `useChat` (B).

## 10. Hoàn thành khi

Cả 5 PR đã merge, FR-12…FR-20 → `xong`, test và build xanh trên `main`, migration chạy được từ DB của bản đầu có sẵn dữ liệu.

## 11. Để cho người làm quyết

Tên file và component · chi tiết chia task · cách đọc SSE so sánh ở client · hình dạng con trỏ · khung xám khi tải · câu chữ phụ chưa nêu ở đây (tiếng Việt, theo giọng hiện có).

## 12. Quyết định mình tự đưa ra

Đã nêu cho người dùng khi duyệt (2026-12-23): xoá project xoá luôn cuộc chat trong đó · 30 tin mỗi trang ·
trần 50 skill, 50 project, 20 tài liệu · skill luôn cần kèm chữ · so sánh tự tắt sau khi chọn và chuyển sang model đã chọn · sửa tin đầu không đổi tên cuộc chat · sửa tin luôn hỏi một model ·
câu lỗi không chọn được · mở lại cuộc chat trong project thì dùng model của câu trả lời cuối · system prompt không tính vào ngân sách 24 000 ký tự.
