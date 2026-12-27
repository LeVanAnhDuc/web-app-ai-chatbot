# Bất biến chịu lực

> **Trả lời:** Sửa gì thì hệ thống sai **âm thầm** — test vẫn xanh mà kết quả vẫn sai?
> **Trạng thái:** 🟡 mặc định đề xuất, chưa rà theo dự án
> **Cập nhật:** 2026-12-26 · commit —
> **Cập nhật khi:** phát hiện một bất biến mới — thường là ngay sau khi ai đó vừa phá nó

<!-- CÁCH ĐIỀN
ĐỌC FILE NÀY TRƯỚC KHI SỬA BẤT KỲ DÒNG CODE NÀO.

Bất biến ở đây KHÁC quy ước code. Quy ước format/naming thì ESLint bắt được; bất
biến thì không có công cụ nào bắt, và vi phạm nó thì code vẫn chạy, test vẫn xanh,
chỉ có kết quả là sai.

VIỆC CỦA BẠN: xoá dòng không áp dụng, thêm bất biến riêng của dự án, đổi sang 🟢.

GIỮ FILE NÀY < 40 DÒNG NỘI DUNG. Nó được đọc mỗi lần sửa code; dài ra là không ai
đọc nữa. Thứ gì không thuộc loại "sai âm thầm" thì bỏ ra khỏi đây.

KHÔNG chứa: quy ước format/naming (-> lint config), kiến trúc (-> architecture.md).
-->

| # | Bất biến | Vi phạm thì sao |
| --- | --- | --- |
| 1 | Thời gian lưu ở **UTC**. Đổi múi giờ chỉ xảy ra ở tầng hiển thị | Lệch một ngày ở biên múi giờ. Test viết theo giờ máy vẫn xanh |
| 2 | Mọi mutation kiểm quyền ở **server**, kể cả khi UI đã ẩn nút | Người dùng gọi API trực tiếp và sửa được dữ liệu của người khác |
| 3 | Chỉ tầng service truy vấn datastore. Route/handler không query trực tiếp | Bỏ qua lớp kiểm quyền và validate nằm trong service |
| 4 | Tiền và số cần chính xác **không dùng float** | Sai số tích luỹ, không tái tạo được, phát hiện sau nhiều tháng |
| 5 | Bản ghi đang được tham chiếu thì **soft-delete**, không hard-delete. **Ngoại lệ chủ ý:** `Conversation`/`Message` xoá thật (`onDelete: Cascade`, và regenerate xoá hẳn hàng assistant cũ khi thay bằng câu mới) — không có bảng nào khác tham chiếu chúng | Thêm bảng tham chiếu Message mà quên rằng xoá cuộc chat kéo theo xoá cứng: dữ liệu mất, không khôi phục được |
| 6 | Tác vụ ghi quan trọng phải **idempotent** theo một khoá | Retry hoặc double-click tạo bản ghi trùng |
| 7 | Migration **chỉ tiến**. Không sửa migration đã chạy ở bất kỳ môi trường nào | Lịch sử schema giữa các môi trường lệch nhau, không hoà giải được |
| 8 | Thứ tự middleware: **auth → validate → handler** | Handler nhận dữ liệu chưa validate, hoặc validate chạy khi chưa biết người gọi |
| 9 | Không tin `id` gửi từ client để xác định quyền sở hữu. Luôn lấy `userId` từ access token | Truy cập chéo dữ liệu giữa các người dùng |
| 10 | ~~(bỏ — ADR-0004 không còn session DB)~~ | |
| 11 | API key nhà cung cấp AI chỉ đọc ở `server/`. Không biến nào chứa key mang tiền tố `NEXT_PUBLIC_`, không trả key qua API | Key bị nhúng vào bundle JS, ai cũng lấy được và dùng hết hạn mức |
| 12 | Cookie token luôn `httpOnly`; client không đọc token. Mọi fetch tới API dùng `credentials: 'include'` | Thiếu `include` thì request chạy như khách — 401 lẻ tẻ chỉ ở trình duyệt, không ở test server |
| 13 | Access và refresh token ký bằng **hai secret khác nhau**; guard chỉ nhận access, `/auth/refresh` chỉ nhận refresh (`typ: "refresh"`) | Refresh token 30 ngày dùng được như access token — test đăng nhập vẫn xanh |
| 14 | `Conversation.lastMessageAt` chỉ do **ghi tin nhắn** đặt (`touch`). Đổi tên cuộc chat không được chạm nó; không bao giờ thêm `@updatedAt` | Đổi tên làm cuộc chat nhảy lên đầu danh sách lịch sử — test không bắt được, người dùng thấy thứ tự sai |
| 15 | `Message.id` do client sinh và chỉ **duy nhất trong một cuộc chat** (khoá `conversationId + id`, ADR-0006). Tra tin nhắn luôn kèm `conversationId` | Tra theo `id` trơn sẽ trúng tin của người khác (lộ sự tồn tại), hoặc báo trùng nhầm giữa hai cuộc chat |
| 16 | `QueryClient` là **một cho mỗi tab**, tạo trong component (`useState`), không bao giờ ở cấp module — client cấp module bị dùng chung giữa các request SSR | Lịch sử chat của người dùng này lộ sang người dùng khác khi render phía server — test jsdom vẫn xanh |
| 17 | Ghi `Conversation.title`, `Message.parts` hoặc `Project.name` thì ghi luôn `titleSearch` / `searchText` / `nameSearch` bằng `normalizeSearch` trong cùng lệnh (ADR-0007) | Cột mặc định là chuỗi rỗng nên không báo lỗi: cuộc chat hoặc project đó biến mất khỏi tìm kiếm, hoặc vẫn ra theo chữ cũ |
| 18 | Trang tin cũ **không bao giờ** vào `useChat` (ADR-0011). Tính trên cả cuộc chat (đếm, cắt, tìm tin) thì xét cả `older` lẫn `messages`; thay `messages` bằng dữ liệu server thì `reset` luôn `older` | Mất hoặc lặp tin khi tải tin cũ giữa lúc stream; sửa tin mà tin cũ vẫn hiện — test không stream vẫn xanh |
| 19 | Lệnh xoá theo đoạn (`replaceFrom`) chỉ chạy **trong khoá** và chỉ khi mọi tin sắp xoá nằm trong `removes` của client. Client liệt kê mọi tin nó có sau tin gốc; không rút gọn thành "tin mới nhất đã biết". Câu trả lời có dùng công cụ còn phải đúng phiên bản client đã thấy (`versions`, `answerVersion`) | Tab cũ xoá hẳn những tin người dùng chưa từng thấy; test một tab vẫn xanh |
| 20 | Skill của một lượt luôn lấy từ **bản chép trên tin người dùng đang được trả lời**, không từ bảng `Skill`, không từ tin cũ hơn; `skillInstructions` không bao giờ ra khỏi server (ADR-0008) | Skill dính sang các tin sau, hoặc "tạo lại" cho câu trả lời theo skill đã sửa — vẫn có câu trả lời nên không ai thấy lỗi |
| 21 | Project của một lượt chat luôn lấy từ **`Conversation.projectId` trong DB**, đọc trong khoá, không từ `projectId` client gửi (chỉ dùng lúc tạo cuộc chat). `GET /conversations` không có `projectId` phải lọc `projectId = null` | Chỉ dẫn, tài liệu của project này lọt vào project khác hoặc ra ngoài — AI vẫn trả lời nên không ai thấy lỗi |
| 22 | Câu trả lời so sánh **chưa được chọn** (`compareId` có, `picked` khác `true`) không bao giờ vào ngữ cảnh, tìm kiếm hay phép hỏi "tin cuối" (ADR-0010). Riêng danh sách tin sắp bị xoá (bất biến 19) thì luôn tính cả hai câu | AI nhớ cả câu người dùng đã bỏ, hoặc trả lời lại chính câu của nó; tìm ra chữ không có trong cuộc chat — câu trả lời vẫn hợp lý nên không ai thấy lỗi |
| 23 | Mọi lần gọi model đều đi qua `UsageService.record` đúng một lần, **kể cả khi bị dừng**, quá hạn hay lỗi, và ghi trước khi client nhận tín hiệu kết thúc (ADR-0012) | Có đường gọi model không tính token: bấm dừng sát lúc xong là dùng miễn phí mãi — câu trả lời vẫn đúng nên không ai thấy lỗi |
| 24 | Kiểm trần (`assertWithinQuota`) chạy **trước mọi lệnh ghi** của lượt, với cùng `startedAt` mà `record` dùng | Hết trần mà tin đang sửa đã bị xoá, hoặc để lại cuộc chat không có câu trả lời; kiểm một ngày mà tính vào ngày khác quanh 00:00 UTC |
| 25 | Mọi route dưới `/admin` có **cả hai** guard theo thứ tự `AccessGuard`, `AdminGuard`. Guard gắn trên từng controller, không phải toàn cục (ADR-0013) | Controller admin mới quên một guard thì người dùng thường đọc và đổi được dữ liệu của mọi tài khoản — test của các route cũ vẫn xanh |
| 26 | `ProviderUsageDaily.day` là ngày theo **múi giờ của nhà cung cấp** (Gemini: giờ Pacific, còn lại UTC), lúc ghi (`UsageService.record`) và lúc đọc (adapter) phải cùng một cách tính (ADR-0014) | Số "còn lại" sai vài giờ mỗi ngày — ngoài khung giờ lệch thì vẫn đúng nên test không bắt được |
| 27 | Đọc hay ghi của một công cụ lấy từ **`plugin.json` của gói**, không từ `annotations` mà server MCP tự khai (ADR-0017). Ứng dụng tự thêm: mọi công cụ là ghi và mặc định hỏi; điều nó tự khai chỉ để hiển thị, không bao giờ là quyền (ADR-0021) | Ứng dụng tự khai "chỉ đọc" cho công cụ ghi thì chạy không ai hỏi — câu trả lời vẫn đúng nên không ai thấy lỗi |
| 28 | Request MCP tới ứng dụng đi qua `McpClientService`, request đăng nhập (OAuth) đi qua `PluginAuthService`, cả hai dùng cùng `createOutboundFetch`. Mỗi lần chạy công cụ gửi `tools/call` **đúng một lần**, không tự thử lại | Mất chặn địa chỉ nội bộ và giới hạn dung lượng; hoặc một việc ghi ở ứng dụng ngoài bị làm nhiều lần |
| 29 | Tham số và kết quả công cụ chỉ nằm trong `Message.parts`: không vào `searchText` (dùng `partsText`), không vào log. Lỗi thô của ứng dụng (`errorText`) dành cho model, không hiển thị cho người dùng | Dữ liệu lấy từ ứng dụng ngoài lọt vào tìm kiếm hoặc log |
| 30 | Lời duyệt được nhận bằng **một lệnh cập nhật có điều kiện** (`claimWaiting`: chỉ khi còn `waiting`) **trước** mọi lệnh gọi (ADR-0019) | Đọc rồi mới ghi thì hai tab hoặc bấm đúp làm một việc ghi chạy hai lần — test một request vẫn xanh |
| 31 | Công cụ không phải đọc được lưu là **"không rõ"** (`outcome: 'unknown'`) trước khi request rời server; kết quả ghi đè sau | Tiến trình chết giữa chừng để lại "chưa chạy", và "Thử lại" ghi lần nữa |
| 32 | Access token chỉ ra khỏi `PluginAuthService` để vào header `Authorization` của request tới ứng dụng; ngoài ra chỉ được gửi tới địa chỉ thu hồi của máy chủ đăng nhập (`revoke`). Refresh token chỉ đi tới máy chủ đăng nhập. Không token nào vào response, log hay câu lỗi. Lỗi của thư viện MCP có thể trích token nên không log, không chuyển tiếp | Token nằm trong log hoặc ra tới trình duyệt; mọi thứ vẫn chạy đúng |
| 33 | Câu trả lời có dùng công cụ **không bao giờ bị xoá hay thay khi client chưa thấy** bản hiện tại (`answerVersion`, ADR-0020) — trừ khi xoá cả cuộc chat —, và câu đã ghi thì không tạo lại | Tab cũ xoá dấu vết một việc đã làm ở ứng dụng ngoài, rồi AI làm lại việc đó |
| 34 | Đăng nhập của ứng dụng tự thêm chỉ đi tới các origin **đã ghim lúc bắt đầu**, lưu cùng lần đăng nhập và token; khi làm mới hay thu hồi không lấy origin mới từ metadata (ADR-0021) | Ứng dụng đổi máy chủ đăng nhập và nhận được refresh token; đăng nhập vẫn chạy đúng |
| 35 | Thêm hay kết nối một ứng dụng: địa chỉ nội bộ và địa chỉ không kết nối được cho **cùng một câu trả lời**, kể cả khi địa chỉ đó chỉ nằm trong metadata đăng nhập | Người dùng dò được mạng nội bộ của server qua chỗ khác nhau giữa hai lỗi |
| 36 | HTML do AI viết chỉ chạy trong `iframe` **không có `allow-same-origin`**, qua `previewDocument` (CSP đứng trước mọi nội dung), và app luôn gửi `frame-src 'none'` (ADR-0024) | Trang đọc được cuộc chat, gọi API bằng phiên của người dùng, hoặc gửi dữ liệu ra ngoài; nhìn bằng mắt vẫn chạy đúng |
| 37 | `id` file do client gửi chỉ được dùng sau `assertUsable` (đúng chủ, và chưa gửi hoặc thuộc đúng tin đang gửi lại hay đang sửa); chữ của file vào ngữ cảnh luôn qua `fileText` (ADR-0027) | Đọc được file của người khác qua câu trả lời của AI, hoặc file chèn được mệnh lệnh; AI vẫn trả lời hợp lý nên không ai thấy lỗi |
| 38 | Mọi nơi đọc trang của một cuộc chat dùng `groupPages` **kèm bản người dùng sửa** (`PageEdit`), và ngữ cảnh đi qua `withPageEdits` trước `buildContext` (ADR-0030) | AI viết tiếp từ bản cũ và xoá mất phần người dùng đã sửa; câu trả lời vẫn hợp lý nên không ai thấy lỗi |
| 39 | Khung xem Word có `allow-same-origin` thì **không bao giờ** kèm `allow-scripts`, và giữ CSP `default-src 'none'` (ADR-0032) | File của người lạ chạy được script với phiên của người dùng; trang vẫn hiện y như cũ |
| 40 | Mọi chỗ cho AI đọc file lấy **bản mới nhất** của nó, và mọi lần ghi bản mới đi qua `addVersion` với bản đã dựa vào, trong khoá của tài khoản (ADR-0033) | AI trả lời theo bản cũ, hoặc bản của người dùng bị bản của AI che mất; cả hai file đều mở được nên không ai thấy lỗi |
| 41 | Route công khai chỉ trả `Share.content`, và bản đó chỉ do `chatCopy`, `pageCopy` tạo ra bằng cách **nêu tên từng trường**; file chỉ ra khi `id` có trong bản chụp (ADR-0035) | Kết quả của ứng dụng, chỉ dẫn hoặc tin nhắn mới lộ cho người lạ; trang chia sẻ nhìn vẫn bình thường |
| 42 | Dòng Word có số tự động giữ nguyên danh sách khi AI sửa: `editWord` bỏ nhãn AI chép lại ("Điều 2.") rồi dùng lại `list` cũ. Vật nằm giữa chữ mà AI không nhắc thì báo lỗi, không tự dời (ADR-0033) | Các điều khoản phía sau đổi số, hoặc chú thích chân trang gắn nhầm chỗ; file vẫn mở bình thường nên không ai thấy lỗi |
