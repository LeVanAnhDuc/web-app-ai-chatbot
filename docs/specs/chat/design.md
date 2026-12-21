# Phần 2 · Chat + chọn model

Liên quan: US-02 · FR-04 · FR-05 · FR-06 · FR-07 · FR-09 (tên tự đặt) · FR-11 · NFR-SEC-01 · NFR-SEC-02 · NFR-SEC-04 · NFR-REL-01 · NFR-REL-02 · NFR-REL-03 · NFR-A11Y-01…05 · NFR-I18N-01 · ADR-0001 · ADR-0002 · ADR-0004

## 1. Ý định

Lõi sản phẩm: gõ câu hỏi, thấy câu trả lời chạy dần, đổi model giữa cuộc chat và thấy rõ model
nào viết câu nào (provider rail, `MASTER.md` §Signature). Mọi tin nhắn được lưu theo tài khoản
để phần 3 liệt kê và mở lại. Dựa trên phần 1 (`docs/specs/auth/`): guard access token, `lib/api`
tự refresh, khung app.

Giao diện đã duyệt: mockup v5 màn 1–5 (không trong repo; `MASTER.md` là nguồn token).

## 2. Mục tiêu · không làm · thất bại dù chạy được

**Mục tiêu** — chat stream với Gemini và OpenRouter; chọn / đổi model; dừng; tạo lại; khung
lỗi có lối ra; gợi ý câu hỏi ở cuộc chat mới; mở lại một cuộc chat qua URL `/c/<id>`.

**Không làm** — danh sách / đổi tên / xoá cuộc chat (phần 3); Groq và danh mục model đầy đủ
(thêm ở cuối chặng, chỉ là cấu hình); key riêng của người dùng; gửi ảnh/file; sửa tin đã gửi;
nhiều phiên bản câu trả lời ("1/2"); giới hạn số tin theo người dùng (Non-Goal).

**Thất bại dù chạy được**
- Key nhà cung cấp lọt ra client (invariant #11).
- Người dùng đọc hoặc ghi vào cuộc chat của người khác bằng cách đổi `conversationId` (invariants #2, #9).
- Client gửi cả lịch sử và server tin lịch sử đó — người dùng "viết hộ" câu trả lời của AI.
- Gõ tiếng Việt bằng bộ gõ (Telex/VNI, IME) mà Enter xác nhận chữ lại gửi luôn tin nhắn dở.
- Câu trả lời đã thấy trên màn hình khác với câu được lưu (dừng giữa chừng nhưng DB lưu bản đủ, hoặc ngược lại).
- Lỗi nhà cung cấp làm giao diện quay vòng mãi (NFR-REL-03).

## 3. Ràng buộc

- Key chỉ đọc ở `server/`: `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY` (tuỳ chọn, chưa dùng). Nhà cung cấp thiếu key → model của nó không xuất hiện ở `GET /api/models`. Không key nào → server vẫn chạy, ô chọn model báo "Chưa có model nào khả dụng".
- Bản dev dùng tạm key của Match CV (chép vào `server/.env`, không commit).
- AI SDK phía server (`streamText`, `toUIMessageStream`, `pipeUIMessageStreamToResponse`), `@ai-sdk/react` `useChat` phía client (ADR-0002). Tra tài liệu AI SDK hiện hành khi cài — API stream đã đổi tên nhiều lần.
- Không có quota theo người dùng (`overview.md` §4).

## 4. Phương án đã cân nhắc

Cách xây phần lõi đã chọn ở ADR-0002 (AI SDK hai phía, SSE). Các lựa chọn trong phần này —
mình đề xuất, người dùng chưa phản đối:

| Điểm | Chọn | Loại |
| --- | --- | --- |
| Lịch sử gửi cho AI | Server nạp từ DB; client chỉ gửi tin mới nhất | Client gửi cả mảng `messages` (mặc định của `useChat`) — client sửa được lịch sử |
| Tạo lại | Thay câu trả lời cuối | Giữ nhiều phiên bản "1/2" — thêm bảng/quan hệ, chưa ai cần |
| Dừng | Client ngắt kết nối → server huỷ lời gọi nhà cung cấp → lưu phần đã có, trạng thái `stopped` | `consumeStream` chạy tới hết — DB lưu bản dài hơn cái người dùng thấy |
| Tên cuộc chat | 60 ký tự đầu của tin nhắn đầu | Nhờ AI đặt tên — tốn thêm một lượt key miễn phí mỗi cuộc chat |
| Ngữ cảnh quá dài | Gửi các tin gần nhất trong ngân sách 24 000 ký tự, luôn gồm tin mới nhất | Tóm tắt lịch sử cũ bằng AI — tốn lượt, phức tạp |

## 5. Thiết kế

### 5.1 Dữ liệu (Prisma, thêm vào schema phần 1)

- `Conversation`: `id` uuid (**client sinh**, xem 5.3) · `userId` → User (xoá user thì xoá) · `title` String (≤100) · `createdAt` · `lastMessageAt` (đặt **tay** mỗi khi lưu tin mới — khoá sắp xếp của phần 3; **không** dùng `@updatedAt` của Prisma, vì đổi tên ở phần 3 không được đẩy cuộc chat lên đầu). Index `(userId, lastMessageAt desc, id)`.
- `Message`: `id` String (id tin nhắn của AI SDK; tin người dùng do client sinh, tin AI do server sinh) — khoá chính · `conversationId` → Conversation (xoá cuộc chat thì xoá tin) · `role` (`user` | `assistant`) · `parts` Json (định dạng `UIMessage.parts` của AI SDK) · `modelId` String? (chỉ tin AI) · `status` (`complete` | `stopped` | `error`) · `errorCode` String? (mã lỗi khi `status = error`, để F5 vẫn dựng lại được khung lỗi) · `createdAt` · `seq` BigInt autoincrement (thứ tự ổn định khi hai tin cùng mili-giây). Index `(conversationId, seq)`.
- Xoá cứng có cascade (không soft-delete): người dùng xoá là muốn mất hẳn (phần 3, "Không khôi phục được"); cascade nên không có tham chiếu mồ côi — khác với tình huống invariant #5 nhắm tới.

### 5.2 Danh mục model — `server/src/ai/models.config.ts`

Một mảng cấu hình, sửa là đổi danh sách, không sửa logic:
`{ id: 'gemini-2.5-flash', provider: 'gemini', label: 'Gemini 2.5 Flash', descriptionKey: 'models.gemini-2.5-flash', providerModelId: 'gemini-2.5-flash', contextChars: 24000 }`.
> **Ghi chú 2026-12-21 (khi build):** `gemini-2.5-flash` trả 404 "no longer available to new users" nên bản đã ship dùng `gemini-3.5-flash-lite` (id app `gemini-flash-lite`) và `nvidia/nemotron-3.5-lightning:free` (id app `nemotron-lightning`) — nguồn đúng là `models.config.ts`. Khoá chính `Message` cũng đã đổi thành `(conversationId, id)` — xem ADR-0006. Phần còn lại của tài liệu giữ nguyên như lúc duyệt.

Bản đầu: **một model Gemini + một model OpenRouter `:free`** đủ để chạy và test; danh sách đầy đủ
thêm ở cuối chặng. Model đầu tiên khả dụng là mặc định. `provider` ∈ `gemini | openrouter | groq`
— màu rail lấy theo `provider` từ token `--provider-*`. Mô tả ngắn (dòng phụ trong ô chọn) nằm ở
`client/messages/vi.json` theo `descriptionKey`.

### 5.3 API (cần đăng nhập — AccessGuard của phần 1)

| Method · path | Vào | Ra | Lỗi |
| --- | --- | --- | --- |
| `GET /models` | — | `{ models: [{ id, provider, label, descriptionKey }] }` chỉ model có key | — |
| `GET /conversations/:id` | — | `{ conversation: { id, title, lastMessageAt }, messages: UIMessage[] }` (mỗi tin AI có `metadata: { modelId, status, errorCode? }`) — **500 tin gần nhất**, không phân trang: ngoại lệ có ý thức với NFR-PERF-01, ghi ở `backlog.md` §Nợ kỹ thuật | `404 NOT_FOUND` nếu không có **hoặc không thuộc người gọi** |
| `POST /chat` | `{ conversationId, isNew, message, modelId, trigger }` | stream UI message (SSE) | trước stream: `400 VALIDATION_FAILED` (`fields.modelId = MODEL_UNAVAILABLE`, `fields.message`) · `404` cuộc chat không có / đã xoá / của người khác |

`POST /chat`:
- `trigger: 'submit-message'` — `message` là tin người dùng (`role: 'user'`, chỉ phần `text`, 1–20 000 ký tự sau trim). Cuộc chat chưa có **và `isNew: true`** (client chỉ đặt `true` khi đang ở `/` và chưa có tin nào) → tạo với `userId` của người gọi, `title` = tin đầu (gộp khoảng trắng, cắt 60 ký tự + "…"). Chưa có mà `isNew: false` → 404 — nhờ vậy một tab cũ còn mở `/c/<id>` sau khi cuộc chat bị xoá ở máy khác **không tạo lại** được nó. Có nhưng của người khác → 404. Client nhận 404 ở đây → hiện trang "Cuộc chat này không còn". Lưu tin người dùng **idempotent theo `message.id`** (NFR-REL-02): `message.id` đã có **và** đã có tin AI sau nó → `409 CHAT_DUPLICATE`, không stream (client bỏ qua); đã có nhưng chưa có tin AI sau nó → không lưu lại, trả lời như lần đầu.
- **Một stream mỗi cuộc chat:** đang có stream cho cuộc chat này (khoá trong bộ nhớ theo `conversationId` — server chạy một tiến trình) → `409 CHAT_BUSY`. Client vốn khoá nút gửi khi đang trả lời; mã này chặn tab thứ hai.
- `trigger: 'regenerate-message'` — không có `message`. Trả lời lại từ lịch sử **không gồm** tin AI cuối. Tin AI cũ **chỉ bị thay khi câu mới thành công** (`complete` hoặc `stopped` có chữ): một transaction xoá tin cũ + lưu tin mới. Lỗi → tin cũ giữ nguyên trong DB, không lưu tin lỗi; client đặt lại tin cũ (`setMessages`) và hiện khung lỗi ngay dưới nó. Nhờ vậy bấm "Thử lại" lúc hết hạn mức không làm mất câu trả lời đang tốt. Tin cuối là của người dùng hoặc là tin AI `error` → trả lời rồi thay tin lỗi (nếu có).
- **Chỉ lưu và gửi phần `text`:** phần suy luận ("reasoning") của model bị bỏ — không stream về client (`sendReasoning: false`), không lưu, không đưa vào ngữ cảnh.
- Nạp lịch sử từ DB theo `seq`, cắt theo `contextChars` của model (bỏ tin cũ nhất trước, luôn giữ tin cuối), `convertToModelMessages` → `streamText` với model từ danh mục + key trong env.
- **Đổi model giữa chừng giữ nguyên ngữ cảnh:** lịch sử lấy từ DB, không phụ thuộc nhà cung cấp — model mới nhận cả các câu trả lời do model cũ viết (dạng `assistant`, không kèm tên model). Tin `error` và tin rỗng không đưa vào ngữ cảnh.
- **Ngân sách ngữ cảnh: 24 000 ký tự cho mọi model** ở bản đầu (người dùng chọn giữ bảo thủ, 2026-12-21). Trường `contextChars` vẫn có trong danh mục để sau này chỉnh theo từng model; tóm tắt (nén) lịch sử cũ cũng để sau — cả hai ở `backlog.md`.
- Id tin AI do server sinh. `messageMetadata` gửi `{ modelId }` ở phần `start` để client tô rail ngay khi bắt đầu.
- Kết thúc: lưu tin AI với `modelId` và `status` — `complete`; `stopped` nếu client ngắt kết nối (server nghe `close` của request → `abort` lời gọi nhà cung cấp; phần lưu là **phần đầu** của câu trả lời, có thể dài hơn cái người dùng thấy một đoạn nhỏ đang trên đường truyền — chấp nhận; dừng trước chữ đầu tiên → lưu tin rỗng `stopped`); `error` + `errorCode` nếu lỗi (kể cả trước chữ đầu tiên — lưu tin rỗng mang mã, để F5 vẫn thấy khung lỗi và nút "Thử lại"). Ngoại lệ: lỗi khi regenerate không lưu gì (xem trên). Đặt `Conversation.lastMessageAt = now` (cả khi lưu tin người dùng). Cuộc chat bị xoá trong lúc đang stream → ghi tin AI thất bại vì khoá ngoại → bắt lỗi, bỏ qua, ghi log mức info; stream không bị ảnh hưởng.
- Timeout (NFR-REL-01): 30 s không có chữ đầu tiên, hoặc 120 s tổng → abort → mã `PROVIDER_TIMEOUT`.
- Lỗi trong stream: `onError` trả về **chỉ mã** (`PROVIDER_RATE_LIMITED` khi nhà cung cấp trả 429 / hết quota, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE` cho 5xx / mạng / còn lại). Không có nội dung lỗi gốc của nhà cung cấp, không có key (NFR-SEC-02, NFR-SEC-06). Log server ghi `modelId` + mã + status gốc, không ghi nội dung tin nhắn.
- Mã mới thêm vào `shared/src/errors.ts`: `PROVIDER_RATE_LIMITED`, `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`, `CHAT_DUPLICATE`, `CHAT_BUSY`; mã trường `MODEL_UNAVAILABLE`, `MESSAGE_EMPTY`, `MESSAGE_TOO_LONG`.

### 5.4 Client

- **Route:** `/` = cuộc chat mới; `/c/[id]` = cuộc chat có sẵn (server component gọi `GET /conversations/:id` chuyển tiếp cookie; 404 → trang "Cuộc chat này không còn" + nút "Cuộc chat mới").
- **`ChatView`** (client) bọc `useChat({ id, messages: initial, transport })`. `transport` = `DefaultChatTransport` với `api` = `${NEXT_PUBLIC_API_URL}/chat`, `credentials: 'include'`, `fetch` = bản bọc dùng `refreshOnce()` khi gặp 401 (cùng cơ chế `lib/api`), `prepareSendMessagesRequest` chỉ gửi `{ conversationId, message: tin cuối, modelId, trigger }`.
- **Cuộc chat mới:** `id = crypto.randomUUID()` khi trang mount. Gửi tin đầu → `window.history.replaceState` sang `/c/<id>` (App Router đồng bộ với history gốc) — không điều hướng, `useChat` giữ nguyên trạng thái đang stream.
- **Ô nhập (Composer):** textarea tự cao tới 8 dòng; Enter gửi, Shift+Enter xuống dòng; **không gửi khi đang soạn bằng bộ gõ** (`isComposing` / keyCode 229); nút gửi mờ khi trống; khi đang trả lời nút thành ■ "Dừng" (`stop()`). Ô chọn model nằm trong ô nhập từ 700px, trên thanh trên cùng dưới 700px (mockup màn 1).
- **Ô chọn model:** `GET /models` một lần; popover nhóm theo nhà cung cấp, chấm màu, dòng mô tả, ✓ ở model đang chọn; model vừa trả `PROVIDER_RATE_LIMITED` mang nhãn "Hết hạn mức" trong 60 s (nhớ ở client, vẫn chọn được). Lựa chọn nhớ ở `localStorage` (`ai-chatbot:model`); model đã nhớ không còn trong danh sách → mặc định. Đổi model chỉ áp dụng cho tin tiếp theo.
- **Tin nhắn:** người dùng — bong bóng phải. AI — rail 3px màu nhà cung cấp, markdown (`react-markdown` + `remark-gfm`, **không** render HTML thô; link mở tab mới `rel="noopener noreferrer"`), khối code có tên ngôn ngữ + nút "Sao chép" + tô màu; dưới mỗi câu: tên model · nhà cung cấp, nút sao chép, nút tạo lại (chỉ câu cuối). Tin `stopped` có dòng nhỏ "Đã dừng".
- **Trước chữ đầu tiên:** 3 chấm nhấp nháy + rail ngắn; khi stream: rail dài theo chữ (tĩnh khi `prefers-reduced-motion`, chỉ "Đang trả lời…").
- **Khung lỗi** (`role="alert"`, dưới tin lỗi): tiêu đề theo mã kèm tên nhà cung cấp ("Gemini đã hết hạn mức miễn phí"), thân nói làm gì tiếp, hai nút: "Thử lại" (`regenerate()`) · "Gửi bằng model khác" (mở ô chọn model; chọn xong → `regenerate()` với model mới). Lỗi mạng khi chưa có phản hồi → cùng khung với mã `PROVIDER_UNAVAILABLE`. Tin AI tải từ DB có `status error` → dựng khung lỗi từ `metadata.errorCode` (F5 vẫn thấy). Tin `stopped` rỗng → chỉ dòng "Đã dừng" + nút tạo lại. `409 CHAT_BUSY` → khung lỗi "Cuộc chat này đang trả lời ở một tab khác."
- **Gợi ý (FR-11):** 4 gợi ý cố định trong `vi.json` (mockup màn 2); bấm là gửi luôn.
- **Cuộn:** tự cuộn theo chữ khi người dùng đang ở cuối; người dùng cuộn lên thì thôi, hiện nút "Xuống cuối".
- **Thanh trên:** tiêu đề cuộc chat (từ 700px), đọc qua hook client `useConversationTitle(id, initialTitle)` để phần 3 cập nhật được sau khi đổi tên mà không tải lại trang.
- **Điểm nối cho phần 3:** `ChatView` nhận prop `onConversationActivity?(event: { id, title, isNew })` — gọi khi gửi tin (ngay lúc `replaceState` với cuộc chat mới) và `onStreamEnd?(id)`. Phần 2 truyền hàm rỗng; phần 3 nối vào cache danh sách.

### 5.5 Kiểm thử

- **Server unit:** cắt ngữ cảnh theo ngân sách (luôn giữ tin cuối, bỏ cũ trước); tạo tiêu đề (gộp khoảng trắng, 60 ký tự + "…", tiếng Việt có dấu không bị cắt giữa ký tự tổ hợp); ánh xạ lỗi nhà cung cấp → mã; danh mục chỉ trả model có key.
- **Server e2e** — nhà cung cấp **giả** (`MockLanguageModel` của `ai/test`, chọn qua cấu hình test), không gọi mạng thật: gửi tin → stream có chữ → DB có 2 tin, tin AI có `modelId`, `status complete`, tiêu đề đúng; gửi lại cùng `message.id` sau khi đã có trả lời → 409 `CHAT_DUPLICATE`, DB vẫn đúng 1 tin người dùng + 1 tin AI; hai request song song cùng cuộc chat → một cái 409 `CHAT_BUSY`; lỗi trước chữ đầu → có tin AI rỗng `status error`, `errorCode PROVIDER_RATE_LIMITED`; **regenerate mà model lỗi → tin AI cũ vẫn nguyên**; regenerate thành công → tin cũ được thay; model giả phát phần reasoning → DB và stream không có phần đó; dừng → `stopped` và chữ đã lưu là phần đầu của câu đầy đủ; cuộc chat của người khác → 404 ở `/chat` và `/conversations/:id`; id chưa có với `isNew: false` → 404 và không có dòng nào được tạo; `modelId` lạ → 400 `MODEL_UNAVAILABLE`; model giả ném lỗi 429 → stream báo `PROVIDER_RATE_LIMITED`, không lưu tin AI; ngắt kết nối giữa chừng → tin AI `stopped` với phần chữ đã có; regenerate → tin AI cũ bị thay; body gửi kèm mảng `messages` giả mạo → bị bỏ qua (lịch sử lấy từ DB); **gửi tin 1 bằng model giả A, tin 2 bằng model giả B → prompt mà B nhận có tin 1 và câu trả lời của A**; tin `error` không có trong prompt; không đăng nhập → 401.
- **Client unit/component:** Composer — Enter gửi, Shift+Enter không, **Enter khi `isComposing` không gửi**, chỉ khoảng trắng không gửi; ô chọn model — nhớ / khôi phục `localStorage`, model nhớ đã biến mất → mặc định, nhãn "Hết hạn mức" hết sau 60 s; khung lỗi — mỗi mã ra đúng chuỗi, hai nút gọi đúng hành động; markdown — `<script>` trong câu trả lời hiện ra dạng chữ, không chạy.
- **Một lần với key thật** (thủ công, không vào CI): Gemini và OpenRouter mỗi bên một câu, đổi model giữa chừng, dừng, tạo lại.
- **Nhìn app thật** (feature-flow §5a): 375 / 768 / 1024 / 1440 — màn 1–5 của mockup.

## 6. Hoàn thành khi

Chat được với cả Gemini và OpenRouter ở 3 cỡ màn hình; F5 ở `/c/<id>` thấy lại đúng cuộc chat,
đúng rail từng câu; test §5.5 xanh; FR-04…07, FR-11 → `xong`; `server/.env.example` có 3 biến key
kèm chỗ lấy; `glossary.md` có Conversation / Message / Provider / Model; README `## Features` một dòng.

## 7. Để cho người làm quyết

Thư viện tô màu code (Shiki hay highlight.js — miễn chạy được ở client và nhẹ) · cách cấu trúc
component chat · cách nghe client ngắt kết nối trong NestJS + Express · chọn model OpenRouter
`:free` cụ thể đang chạy được lúc làm.

## 8. Quyết định mình tự đưa ra (người dùng chưa xác nhận)

Toàn bộ bảng §4 · URL `/c/<id>` · `isNew` chặn tạo lại cuộc chat đã xoá · một stream mỗi cuộc chat (khoá trong bộ nhớ) · regenerate chỉ thay khi thành công · lưu tin lỗi kèm `errorCode` · bỏ phần reasoning · tải tối đa 500 tin gần nhất · gợi ý cố định thay vì sinh bằng AI · nhãn "Hết hạn mức" chỉ nhớ
60 s ở client · danh mục model bản đầu chỉ 2 model (người dùng: "chi tiết thêm ở cuối chặng").
