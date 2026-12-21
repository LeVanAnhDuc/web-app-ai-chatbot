# Phần 1 · Khung dự án + đăng nhập

Liên quan: US-01 · FR-01 · FR-02 · FR-03 · NFR-SEC-01 · NFR-SEC-02 · NFR-SEC-03 · NFR-SEC-04 · NFR-SEC-06 · NFR-A11Y-01…05 · NFR-I18N-01 · NFR-REL-03 · ADR-0001 · ADR-0002 · ADR-0003 · ADR-0004

## 1. Ý định

Đây là phần đầu trong ba phần của bản đầu (`scope.md`): **khung + đăng nhập** → chat → lịch sử.
Lịch sử chat gắn với tài khoản, nên trước khi chat được phải có tài khoản và một khung app
chỉ vào được khi đã đăng nhập. Phần này cũng dựng toàn bộ bộ khung kỹ thuật (monorepo, DB,
design tokens, i18n) mà hai phần sau dựa vào.

Giao diện cả ba phần đã được duyệt một lần (mockup v5, 2026-12-21; không lưu trong repo).
Token và quy tắc thị giác nằm ở `docs/design-system/ai-chatbot/MASTER.md` — làm theo file đó.

## 2. Mục tiêu · không làm · thất bại dù chạy được

**Mục tiêu**
- Đăng ký, đăng nhập, đăng xuất bằng email + mật khẩu; phiên đăng nhập giữ qua lần mở trình duyệt sau.
- Khung app sau đăng nhập ở 3 cỡ: thanh bên cố định từ 1024px, ngăn kéo dưới 1024px.
- Repo chạy được từ clone sạch bằng các lệnh trong `CLAUDE.md` gốc.

**Không làm ở phần này** — chat, chọn model, ô nhập, gợi ý (phần 2); danh sách / đổi tên / xoá
cuộc chat (phần 3); quên mật khẩu, xác minh email, đăng nhập Ducker ID (để sau, `overview.md` §4).

**Thất bại dù chạy được**
- Token đọc được từ JavaScript (invariant #12), hoặc refresh token dùng được thay access token (invariant #13).
- Người dùng đang dùng bị đá về trang đăng nhập mỗi 15 phút vì refresh không chạy.
- Đăng nhập sai cho biết email có tồn tại hay không — qua thông báo **hoặc** qua thời gian phản hồi.
- Trang trong app lộ nội dung (dù chỉ một khung hình) trước khi chuyển về trang đăng nhập.
- Lỗi mạng / 5xx làm nút treo ở trạng thái đang gửi (NFR-REL-03).

## 3. Ràng buộc

- pnpm 10, `packageManager` ghim trong mọi `package.json`, chỉ commit `pnpm-lock.yaml`.
- PostgreSQL chạy local, không Docker (giống thế hệ một trong workspace). DB `aichatbot`, test `aichatbot_test`.
- Cổng dev: server `:5400`, client `:3400` — không đụng `:5000 :3000 :5200 :5300 :3300` của các app khác.
- Chuỗi hiển thị không hardcode (NFR-I18N-01): một locale `vi`, qua next-intl. Server trả **mã lỗi**, không trả câu chữ.

## 4. Phương án đã cân nhắc

Phương án đăng nhập (người dùng chọn): **email + mật khẩu tự làm** — loại Ducker ID OIDC
(phụ thuộc app khác đang chạy) và Google (cần OAuth app) — ADR-0003. Cách giữ phiên (người
dùng chọn): **JWT access 15 phút + refresh 30 ngày, cả hai trong cookie httpOnly, chưa lưu
refresh token** — loại session DB (đề xuất ban đầu) và refresh token lưu DB (để sau). Cái mất:
không thu hồi được token — ADR-0004, `backlog.md` §Nợ kỹ thuật.
Stack, cách client gọi server, cổng: ADR-0002.

## 5. Thiết kế

### 5.1 Repo

```
package.json            root: packageManager, husky + lint-staged (giống Match CV)
pnpm-workspace.yaml     shared, server, client
shared/                 TS thuần, không phụ thuộc framework: quy tắc mật khẩu, chuẩn hoá
                        email, mã lỗi API (const + type). server và client cùng import
                        `@ai-chatbot/shared` — một bản, một bộ test
server/                 NestJS
  prisma/schema.prisma
  src/{prisma,users,auth,health}/
  test/                 e2e supertest (DB test)
  .env.example
client/                 Next.js App Router
  app/(auth)/login · app/(auth)/register
  app/(app)/            layout cần đăng nhập + trang chính
  components/ui/        shadcn
  lib/api.ts            fetch tới server, luôn credentials: 'include'
  messages/vi.json
  .env.example
```

`.env.example` tách theo từng bên vì Next.js chỉ đọc env trong thư mục của nó. File
`.env.example` ở gốc thành một trang trỏ tới hai file đó — **quyết định của mình**, xem §8.

### 5.2 Dữ liệu (Prisma)

- `User`: `id` (uuid) · `email` (unique, đã chuẩn hoá) · `passwordHash` · `createdAt` · `updatedAt`.
- Không có bảng session / refresh token (ADR-0004).
- Thời gian lưu UTC (invariant #1).

### 5.3 API (tiền tố `/api`)

| Method · path | Vào | Ra thành công | Lỗi |
| --- | --- | --- | --- |
| `POST /auth/register` | `{ email, password }` | `201 { user }` + 2 cookie | `409 AUTH_EMAIL_TAKEN` · `400 VALIDATION_FAILED` · `429 RATE_LIMITED` |
| `POST /auth/login` | `{ email, password }` | `200 { user }` + 2 cookie | `401 AUTH_INVALID_CREDENTIALS` · `400` · `429` |
| `POST /auth/refresh` | — (cookie `refresh_token`) | `200 { user }` + cặp cookie mới | `401 AUTH_REFRESH_INVALID` (thiếu, sai chữ ký, hết hạn, user không còn) — kèm xoá 2 cookie |
| `POST /auth/logout` | — | `204` + xoá 2 cookie | luôn `204` |
| `GET /auth/me` | — (cookie `access_token`) | `200 { user }` | `401 UNAUTHENTICATED` (thiếu / hết hạn / user không còn) |
| `GET /health` | — | `200 { status: "ok" }` | — |

- Mọi route đổi trạng thái (`POST/PATCH/PUT/DELETE`) còn qua `requestGuard` (ADR-0005): `403 FORBIDDEN_ORIGIN` khi header `Origin` có mặt mà khác `CLIENT_ORIGIN` · `400 VALIDATION_FAILED` khi có body không phải `application/json`.
- `user` = `{ id, email }`. Không bao giờ trả `passwordHash`.
- Thân lỗi thống nhất: `{ code, fields?: { email?: code, password?: code }, retryAfterSeconds? }`. Không có stack trace, tên bảng, SQL (NFR-SEC-06).
- Rate limit `register` + `login` + `refresh`: 10 req/phút/IP, tính riêng từng route (NFR-SEC-03).
- Thứ tự: guard xác thực → validate → handler (invariant #8). Controller không gọi Prisma (invariant #3).

### 5.4 Quy tắc dữ liệu vào

- Email: trim + lowercase trước khi validate và lưu; định dạng email hợp lệ; tối đa 254 ký tự.
- Mật khẩu: 8–128 ký tự · có ít nhất một chữ cái và một chữ số · không trùng email (không phân biệt hoa thường). Cùng một bộ quy tắc ở client (hiện từng điều kiện, chuyển xanh khi đạt — như mockup) và server (quyết định cuối).
- "Nhập lại mật khẩu" chỉ kiểm ở client; server không nhận trường này.

### 5.5 Token (ADR-0004)

| | `access_token` | `refresh_token` |
| --- | --- | --- |
| Ký bằng | `JWT_ACCESS_SECRET` (HS256) | `JWT_REFRESH_SECRET` — khoá khác (invariant #13) |
| Payload | `{ sub }` | `{ sub, typ: "refresh" }` |
| Hạn | 15 phút | 30 ngày, trượt: mỗi lần refresh phát refresh mới 30 ngày |
| Cookie | `httpOnly`, `SameSite=Lax`, `Path=/`, `Secure` ở production, `Max-Age` = hạn | như trái nhưng `Path=/api/auth` — chỉ đi kèm request tới `/api/auth/*` |

- Đăng nhập / đăng ký thành công → đặt cả hai cookie.
- Guard (`/auth/me` và từ phần 2 là mọi route cần đăng nhập): kiểm chữ ký + hạn của `access_token`, không nhận token có `typ`. `/auth/me` tra thêm user trong DB — user đã bị xoá → 401.
- `/auth/refresh`: kiểm `refresh_token` bằng `JWT_REFRESH_SECRET`, `typ === "refresh"`, user còn tồn tại → cặp mới. Sai bất kỳ điều gì → 401 + xoá 2 cookie. Rate limit chung với login.
- Đăng nhập với email không tồn tại vẫn chạy một lần argon2 verify với hash giả, để thời gian phản hồi không lộ email.
- Đăng xuất: xoá 2 cookie (`Max-Age=0`, đúng `Path` của từng cookie). Token đã phát vẫn hợp lệ tới hạn — nợ đã ghi.
- Secret ≥ 32 byte ngẫu nhiên, chỉ đọc từ env; thiếu thì server không khởi động (NFR-SEC-04).
- CSRF: cookie `SameSite=Lax` + CORS chỉ cho phép `CLIENT_ORIGIN`, có credentials + mọi mutation là `POST` với `Content-Type: application/json` (trình duyệt buộc preflight).

### 5.6 Client

- **Chặn trang:** `app/(app)/layout.tsx` (server component) gọi `GET /api/auth/me`, chuyển tiếp cookie `access_token` của request. `200` → render khung app. `401` → **không render nội dung nào**, chỉ render `<SessionGate>` (client, màn hình trống có chỉ báo tải). Vì `refresh_token` có `Path=/api/auth` nên server Next.js không thấy nó, và server component cũng không đặt cookie được — refresh phải chạy ở trình duyệt:
  - `SessionGate` gọi `POST /api/auth/refresh` → thành công → `router.refresh()` (layout chạy lại với access mới) · thất bại → `router.replace('/login?next=<đường dẫn hiện tại>')`.
- Trang `(auth)`: access hợp lệ → về `/` (hoặc `next`). Chỉ còn refresh thì vẫn hiện form — chấp nhận, đăng nhập lại là xong.
- **`next`:** chỉ nhận đường dẫn tương đối bắt đầu bằng một `/` (không `//`, không scheme) — chống open redirect. Sai thì về `/`.
- **Refresh khi đang dùng (`lib/api.ts`):** mọi fetch nhận `401` (trừ chính `/auth/login`, `/auth/register`, `/auth/refresh`) → gọi refresh **một lần** rồi gửi lại request. Nhiều request cùng 401 thì dùng chung **một** lời gọi refresh đang chạy (single-flight). Refresh thất bại → `/login?next=…`. Hai tab cùng refresh một lúc không sao: refresh token chưa lưu nên cả hai đều thành công.
- **Form:** validate ở client trước khi gửi; khi đang gửi nút bị khoá và có chỉ báo; lỗi mạng / 5xx hiện khung lỗi trên đầu form ("Không kết nối được máy chủ. Thử lại."), nút bấm lại được. `429` hiện thời gian chờ từ `retryAfterSeconds`. Lỗi trường gắn `aria-describedby`; khung lỗi form `role="alert"`.
- **Đăng nhập sai:** giữ email, xoá mật khẩu, focus vào ô mật khẩu.
- **Giao diện** theo `MASTER.md` §Auth: từ 1024px chia đôi, bên phải là khung xem trước chạy đoạn chat mẫu lặp lại (tĩnh khi `prefers-reduced-motion`); dưới 1024px chỉ có form + dải 3 chip nhà cung cấp. Ô nhập 48px có icon, nút hiện/ẩn mật khẩu.
- **Khung app:** thanh bên (thương hiệu, hàng "Cuộc chat mới" đang chọn, vùng lịch sử trống với dòng "Chưa có cuộc chat nào", email + nút đăng xuất); thanh trên với nút ☰ dưới 1024px; ngăn kéo có lớp mờ, đóng bằng Esc / bấm ra ngoài / nút ✕, focus bị giữ trong ngăn kéo khi mở. Vùng chính chỉ có lời chào "Hôm nay bạn cần gì?" — ô nhập và gợi ý thuộc phần 2.
- shadcn/ui là nền component; màu, font, bo góc ghi đè bằng token của `MASTER.md`. Icon: Lucide.

### 5.7 Kiểm thử

- **Server, unit (Vitest):** phát/kiểm access và refresh token, từ chối token sai loại.
- **Server, e2e (Vitest + supertest, DB `aichatbot_test`):** mỗi dòng bảng §5.3 có ít nhất một test, gồm: không trả `passwordHash`; cả hai cookie có `HttpOnly` và đúng `Path`; access hết hạn → `/me` 401, refresh → `/me` 200; **refresh token đưa vào chỗ access bị 401 và ngược lại** (invariant #13); refresh hết hạn / user đã xoá → 401 + cookie bị xoá; rate limit trả 429 ở lần thứ 11. Thời gian hết hạn kiểm bằng cách giả đồng hồ, không chờ thật.
- **Shared, unit (Vitest):** quy tắc mật khẩu, chuẩn hoá email — test một lần ở `shared/`.
- **Client, unit (Vitest):** kiểm `next`; ánh xạ mã lỗi → chuỗi `vi.json` (mỗi mã trong `shared` có chuỗi); `lib/api` — 401 → refresh một lần → gửi lại; 3 request cùng 401 → chỉ 1 lời gọi refresh; refresh lỗi → chuyển tới login.
- **Nhìn trên app thật** (feature-flow §5a): 375 / 768 / 1024 / 1440, bàn phím đi hết form và ngăn kéo, focus luôn thấy.
- Dự án chưa có bộ regression e2e (`Regression tests:` không có trong `CLAUDE.md`) → không có §2b/§5b.

## 6. Hoàn thành khi

- Clone sạch → các lệnh trong `CLAUDE.md` → đăng ký, đăng xuất, đăng nhập lại được ở cả 3 cỡ màn hình.
- Toàn bộ test §5.7 xanh; `type-check`, `lint` sạch ở cả hai gói.
- `scope.md`: FR-01, FR-02, FR-03 → `xong`. README `## Features` có một dòng. `CLAUDE.md` gốc có bảng lệnh.

## 7. Để cho người làm quyết

Phiên bản cụ thể của từng thư viện (ghim lúc cài, tra tài liệu mới nhất) · cách tổ chức file
bên trong mỗi module NestJS · cấu hình ESLint/Prettier (theo Match CV) · cơ chế chặn trang của
Next.js nếu bản cài đặt có cách tốt hơn layout server component — miễn là không lộ nội dung trước
khi chuyển hướng.

## 8. Quyết định mình tự đưa ra (người dùng chưa xác nhận)

- Chi tiết JWT trong ADR-0004 (người dùng đã chọn JWT access 15 phút + refresh, chưa lưu
  refresh): hạn refresh 30 ngày, trượt mỗi lần refresh; `refresh_token` có `Path=/api/auth`;
  refresh chạy ở trình duyệt qua `SessionGate` + `lib/api` (§5.6).
- `.env.example` tách theo bên, file gốc chỉ trỏ tới.
- Thêm gói thứ ba `shared/` để quy tắc mật khẩu và mã lỗi chỉ có một bản.
- **Phần 1 chỉ chạy local.** Cookie đặt cho host của API, nên khi triển khai thật thì client và
  API phải chung một site (vd. `app.x.com` + `api.x.com`, cookie `Domain=.x.com`) và cần
  `trust proxy` để rate limit theo IP thật. Việc này chốt khi chọn nơi triển khai (`overview.md`
  §5 còn trống) — ghi ở `backlog.md`. Code phần 1 đọc `COOKIE_DOMAIN` tuỳ chọn để không phải sửa lại.
- Cổng `:5400` / `:3400`.
- next-intl với một locale `vi` để giữ NFR-I18N-01.
- Không có trường "tên hiển thị" khi đăng ký; avatar lấy chữ cái đầu của email.
