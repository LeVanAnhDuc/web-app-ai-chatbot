# Phần 3 · Lịch sử chat

Liên quan: US-03 · FR-08 · FR-09 · FR-10 · NFR-PERF-01 · NFR-PERF-04 · NFR-SEC-01 · NFR-I18N-02 · NFR-A11Y-02 · NFR-A11Y-03 · NFR-REL-03 · ADR-0001

## 1. Ý định

Quay lại cuộc chat cũ trên bất kỳ máy nào: thanh bên liệt kê cuộc chat của người dùng, mới nhất
trên cùng, nhóm theo ngày; đổi tên và xoá từ menu ⋯. Bảng `Conversation` / `Message` và trang
`/c/<id>` đã có từ phần 2 (`docs/specs/chat/`) — phần này thêm danh sách, đổi tên, xoá và nối
thanh bên với cuộc chat đang mở.

**Thứ tự làm:** phần 1 → 2 → 3 trên cùng một branch, nối tiếp; phần 3 được sửa code của phần 2
qua các điểm nối phần 2 để sẵn (`onConversationActivity`, `onStreamEnd`, `useConversationTitle` —
`docs/specs/chat/design.md` §5.4). Khoá sắp xếp là `Conversation.lastMessageAt` (đặt tay khi có tin
mới, không phải `@updatedAt`) — đổi tên không đụng tới nó.

Giao diện đã duyệt: mockup v5 màn 1, 6, 7; menu ⋯ theo `MASTER.md` §Menus (mở **ngay dưới** nút ⋯,
canh mép trái theo nút, kéo sang phải ra ngoài thanh bên, đè lên vùng chat; thiếu chỗ bên phải
thì canh mép phải, mở sang trái).

## 2. Mục tiêu · không làm · thất bại dù chạy được

**Mục tiêu** — danh sách tải dần; mở lại; đổi tên tại chỗ; xoá có xác nhận; cuộc chat vừa có tin
mới nhảy lên đầu; cuộc chat mới xuất hiện ngay sau tin đầu.

**Không làm** — tìm kiếm, ghim, thư mục, chia sẻ, khôi phục sau khi xoá, xoá hàng loạt.

**Thất bại dù chạy được**
- Thấy, đổi tên hay xoá được cuộc chat của người khác bằng cách đổi id (invariants #2, #9).
- Cuộn tải thêm bị trùng hoặc sót dòng khi có cuộc chat mới chen vào giữa hai lần tải.
- Nhóm "Hôm nay" sai lúc gần nửa đêm vì tính theo UTC thay vì giờ máy người dùng (invariant #1, NFR-I18N-02).
- Menu ⋯ bị khung thanh bên hoặc ngăn kéo cắt mất.
- Xoá cuộc chat đang mở mà vẫn đứng ở trang của nó.

## 3. Ràng buộc

- Phân trang mặc định 20, tối đa 100 (NFR-PERF-01); index `(userId, lastMessageAt desc, id)` đã có từ phần 2 (NFR-PERF-04).
- Thời gian trả về dạng ISO UTC; nhóm ngày tính ở client theo múi giờ trình duyệt.

## 4. Phương án đã cân nhắc

| Điểm | Chọn (đề xuất của mình) | Loại |
| --- | --- | --- |
| Phân trang | Con trỏ `(lastMessageAt, id)` | `offset` — trùng / sót dòng khi danh sách đổi giữa hai lần tải |
| Trạng thái danh sách ở client | TanStack Query `useInfiniteQuery` + cập nhật lạc quan | Context tự viết — tự làm cache, tải lại, đồng bộ sau khi gửi tin |
| Tên cuộc chat | 60 ký tự đầu (đã làm ở phần 2) + đổi tên tay | AI đặt tên — tốn lượt key miễn phí |
| Xoá | Xoá cứng có cascade, hỏi xác nhận | Soft-delete + thùng rác — người dùng chưa cần khôi phục; giữ nội dung lâu hơn ý muốn |
| Menu ⋯ | shadcn `DropdownMenu` (Radix): `side="bottom" align="start"`, tự lật khi thiếu chỗ, render qua portal | Tự tính vị trí — Radix đã có tránh va chạm + portal |
| ⋯ trên màn cảm ứng | Luôn hiện ở thiết bị không có hover (`@media (hover: none)`) | Nhấn giữ — khó phát hiện, xung đột cuộn |

## 5. Thiết kế

### 5.1 API (cần đăng nhập)

| Method · path | Vào | Ra | Lỗi |
| --- | --- | --- | --- |
| `GET /conversations` | `?cursor=&limit=` (1–100, mặc định 20) | `{ items: [{ id, title, lastMessageAt }], nextCursor: string \| null }` sắp `lastMessageAt desc, id desc` | `400 VALIDATION_FAILED` (cursor hỏng, limit ngoài khoảng) |
| `PATCH /conversations/:id` | `{ title }` trim, gộp khoảng trắng, 1–100 ký tự | `200 { conversation: { id, title, lastMessageAt } }` — **không** đổi `lastMessageAt` (đổi tên không làm cuộc chat nhảy lên đầu) | `400` (`fields.title`: `TITLE_EMPTY` / `TITLE_TOO_LONG`) · `404` |
| `DELETE /conversations/:id` | — | `204`, xoá luôn tin nhắn (cascade) | `404` nếu không có hoặc của người khác |

- Con trỏ = base64url của `{ lastMessageAt (ISO, mili-giây), id }`; truy vấn `WHERE (lastMessageAt, id) < (cursor)`.
- Giới hạn đã biết: một cuộc chat ở trang sau nhận tin mới từ máy khác sẽ nhảy lên trên con trỏ và không xuất hiện ở trang kế cho tới lần tải lại — TanStack Query tải lại khi cửa sổ được focus lại (mặc định `refetchOnWindowFocus`) là đủ; không làm cơ chế riêng.
- Mọi truy vấn lọc theo `userId` từ access token, không theo dữ liệu client gửi (invariant #9). Không thuộc người gọi → 404, không phải 403 (không lộ sự tồn tại).
- Mã mới trong `shared`: trường `TITLE_EMPTY`, `TITLE_TOO_LONG`.

### 5.2 Client

- **Danh sách:** `useInfiniteQuery(['conversations'])`; tải trang kế khi phần tử cuối vào khung nhìn (`IntersectionObserver`); đang tải → 3 dòng khung xám; lỗi → dòng "Không tải được lịch sử" + "Thử lại"; rỗng → "Chưa có cuộc chat nào".
- **Nhóm** theo ngày địa phương: "Hôm nay" (cùng ngày lịch) · "7 ngày trước" (1–7 ngày) · "Cũ hơn". Hàm thuần, nhận `now` để test.
- **Đồng bộ với phần 2:** gửi tin đầu ở cuộc chat mới → chèn `{ id, title, lastMessageAt: now }` lên đầu cache; mỗi tin gửi ở cuộc chat có sẵn → đưa dòng đó lên đầu. Khi stream xong → `invalidateQueries` để lấy `lastMessageAt` thật.
- **Dòng đang chọn** = id trong URL (`/c/[id]`); "Cuộc chat mới" được chọn khi ở `/`. Bấm một dòng trên ngăn kéo (<1024px) → đóng ngăn kéo.
- **Menu ⋯:** icon + chữ, 44px mỗi mục; "Đổi tên" (bút) · đường kẻ · "Xoá cuộc chat" (thùng rác, chữ và icon màu đỏ). ⋯ hiện khi hover / focus / dòng đang chọn / menu đang mở; luôn hiện khi `(hover: none)`.
- **Đổi tên tại chỗ:** dòng thành ô nhập đã chọn sẵn chữ; Enter hoặc rời ô → lưu (cập nhật lạc quan, lỗi thì trả tên cũ + toast lỗi); Esc → huỷ; tên rỗng → huỷ, không gọi API. Tiêu đề trên thanh trên cùng cập nhật theo.
- **Xoá:** `AlertDialog` — "Xoá cuộc chat này?" / "“<tên>” và toàn bộ tin nhắn trong đó sẽ bị xoá. Không khôi phục được." / nút "Huỷ" (focus mặc định) và "Xoá cuộc chat" (đỏ). Xong → bỏ khỏi cache; nếu đang mở cuộc chat đó → `router.replace('/')`.
- **Cuộc chat không còn:** trang 404 của `/c/[id]` (đã có ở phần 2) — thêm bỏ dòng đó khỏi cache nếu còn. Tab cũ gửi tin vào cuộc chat đã xoá → `POST /chat` trả 404 (phần 2 dùng `isNew`) → cùng trang đó; cuộc chat **không** bị tạo lại.
- **Xoá khi đang trả lời:** được phép; client gọi `stop()` trước khi gọi `DELETE`. Server bỏ qua lỗi ghi tin AI vào cuộc chat đã mất (phần 2 §5.3).
- **Đăng xuất:** xoá toàn bộ cache TanStack Query (`queryClient.clear()`), để người đăng nhập sau trên cùng máy không thấy danh sách cũ.
- **Chi tiết thị giác** (mockup v5 không nằm trong repo; mô tả ở đây là đủ để làm): ô đổi tên chiếm đúng dòng 40px, nền trắng, viền `--color-input-border`, focus ring theo `MASTER.md`; dòng tải là 3 thanh xám `--color-border` cao 12px, bo `--radius-sm`, rộng 80% / 60% / 70%; hộp thoại xoá rộng tối đa 420px, giữa màn, lớp mờ `--color-overlay`, nút phải-dưới; menu ⋯ ở 768px mở sang phải dưới nút như desktop (ngăn kéo 300px còn chỗ). Bản mockup để đối chiếu ở `.superpowers/brainstorm/1292-1797844174/content/chat-screens-v5.html` của bản checkout chính.

### 5.3 Kiểm thử

- **Server e2e:** 25 cuộc chat → trang 1 có 20 + `nextCursor`, trang 2 có 5 + `null`, không trùng / sót; **tạo một cuộc chat mới giữa hai lần tải → trang 2 vẫn không trùng / sót**; `limit=101` và cursor hỏng → 400; người B không thấy cuộc chat của A trong danh sách, `PATCH`/`DELETE` cuộc chat của A → 404 và dữ liệu A không đổi; `PATCH` tên 101 ký tự / chỉ khoảng trắng → 400; `PATCH` không đổi thứ tự danh sách; `DELETE` → tin nhắn của nó cũng mất.
- **Client unit:** nhóm ngày với `now` = 23:59 và 00:01 giờ địa phương (`Asia/Ho_Chi_Minh`) — dòng tạo lúc 23:30 hôm trước nằm đúng nhóm; đổi tên — Enter lưu, Esc huỷ, rỗng huỷ không gọi API, lỗi trả tên cũ; xoá cuộc chat đang mở → `replace('/')`; menu có đúng 2 mục với `role="menuitem"`, mục xoá có class màu đỏ.
- **Nhìn app thật:** 375 / 768 / 1024 / 1440 — menu ⋯ đúng vị trí mỗi cỡ (desktop & tablet mở sang phải dưới nút, điện thoại mở sang trái), không bị cắt; bàn phím: Tab tới ⋯, Enter mở, mũi tên chọn, Esc đóng và trả focus.

## 6. Hoàn thành khi

Mở app trên trình duyệt khác thấy đúng lịch sử; đổi tên, xoá chạy ở 3 cỡ màn hình; test §5.3 xanh;
FR-08, FR-09, FR-10 → `xong`; README `## Features` một dòng; `backlog.md` §Đang làm trống hoặc trỏ
sang việc tiếp theo.

## 7. Để cho người làm quyết

Kích thước khung tải · toast dùng component nào (shadcn `sonner` là lựa chọn tự nhiên) · cách
TanStack Query Provider được đặt trong khung app.

## 8. Quyết định mình tự đưa ra (người dùng chưa xác nhận)

Toàn bộ bảng §4 · đổi tên không đẩy cuộc chat lên đầu · 404 thay 403 cho cuộc chat của người khác ·
chấp nhận giới hạn phân trang khi cuộc chat nhảy lên trong lúc cuộn (tải lại khi focus là đủ) ·
xoá khi đang trả lời thì dừng trước · xoá cache khi đăng xuất · phần 3 sửa code phần 2 qua các điểm nối có sẵn.
