# Đang làm · Việc tiếp theo · Nợ

> **Trả lời:** Đang làm gì, tiếp theo làm gì, và đang nợ những gì?
> **Trạng thái:** 🟡 một phần
> **Cập nhật:** 2026-12-27 · commit —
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

**Đợt 4** (duyệt ngày 27.12.2026): mười phần, mỗi phần một Pull Request, xếp chồng theo thứ tự này, không tự merge.

- [x] 1. Layout Quản trị và Cài đặt (`docs/specs/console/`).
- [x] 2. Chế độ tối (`docs/specs/dark-mode/`).
- [x] 3. Giao diện tiếng Anh và tiếng Việt (`docs/specs/i18n/`).
- [x] 4. Artifact: xem theo thiết bị (Phone, Tablet, Desktop, tự chỉnh) và sửa code (`docs/specs/artifact-edit/`).
- [x] 5. File của tôi: danh sách, xem như xem ảnh, xoá có xác nhận; giữ PDF gốc (`docs/specs/my-files/`).
- [x] 6. Word, Excel: đọc và xem trước (`docs/specs/office-read/`).
- [x] 7. Word, Excel: AI sửa hoặc tạo, người dùng sửa ngay trong app, lưu thành phiên bản (`docs/specs/office-edit/`).
- [x] 8. Micro thành chữ (Groq Whisper) và nút đọc to câu trả lời (giọng của máy, không có thì Gemini) (`docs/specs/voice/`).
- [x] 9. Chia sẻ cuộc chat hoặc artifact bằng link: ai có link cũng xem, chỉ đọc, chụp tại lúc chia sẻ, ẩn file đính kèm (`docs/specs/share/`).
- [ ] 10. Trang Chỉ dẫn riêng (duyệt ngày 27.12.2026, làm sau khi người dùng xem xong phần 9): câu mẫu bấm để thêm, chia nhóm "Về bạn" và "Cách trả lời"; danh sách project đã tắt chỉ dẫn riêng, bấm để mở; "Thử ngay": một câu hỏi, hai câu trả lời cạnh nhau, có và không có chỉ dẫn.

**Ứng dụng** (`docs/specs/plugins/design.md`, FR-26…32), ba phần, mỗi phần một kế hoạch và một Pull Request:

- [x] Phần 1: chợ, gói không cần đăng nhập (Context7, DeepWiki), công cụ đọc trong chat, bật tắt theo cuộc chat (FR-26, 28, 31).
- [ ] Phần 2: đăng nhập (Notion, Linear), mã hoá token, quyền và khung duyệt, công cụ ghi (FR-27, 29). Code xong, mới thử với ứng dụng và máy chủ đăng nhập giả.
  **Đang chờ:** người dùng đăng nhập thật lần đầu vào Notion và Linear; mỗi gói thử một câu đọc và một lệnh ghi đã duyệt bằng cả hai model, gói không đạt thì bỏ. Tên công cụ của Linear là tạm cho tới lần đó.
- [x] Phần 3: skill đi kèm gói, địa chỉ MCP riêng (FR-30, 32). Nhánh xếp trên phần 2 nên merge sau phần 2.
  Đã thử thật ngày 25.12.2026: `/deepwiki:hoi-repo` và `/context7:tra-tai-lieu` bằng Gemini Flash-Lite và Nemotron; thêm DeepWiki bằng địa chỉ và cho phép một lần gọi bằng Nemotron.
  **Còn chờ:** skill của Notion và Linear, thử cùng lần đăng nhập thật ở phần 2.

Khi lên bản mới: `server/.env` phải có `CREDENTIALS_KEY`, và chạy migration trước khi khởi động server (production: `prisma migrate deploy`).

## Việc tiếp theo

| Việc | Liên quan | Ưu tiên | Vì sao ưu tiên đó |
| --- | --- | --- | --- |
| Người dùng gắn API key riêng | — | sau | Đã hứa trong yêu cầu ban đầu, ngoài bản đầu |
| Ngân sách ngữ cảnh theo từng model (Gemini ~1M token, OpenRouter ~128k) thay cho 24 000 ký tự chung | FR-04 | sau | Người dùng chọn bảo thủ trước; nâng lên thì AI nhớ cuộc chat dài hơn nhưng nhanh hết hạn mức token/phút hơn |
| Nén lịch sử cũ bằng tóm tắt AI khi vượt ngân sách | FR-04 | sau | Giữ ý đầu cuộc chat dài; tốn thêm lượt key mỗi lần tóm tắt |
| Chọn nơi triển khai; client + API chung một site, `COOKIE_DOMAIN`, `trust proxy` | FR-02 · ADR-0004 | trước khi deploy | Cookie token không qua được hai domain khác site — app sẽ đẩy mọi người về trang đăng nhập |

## Nợ kỹ thuật — cố ý làm tạm

| Chỗ nào | Đã đánh đổi gì | Vì sao chấp nhận | Khi nào buộc phải trả |
| --- | --- | --- | --- |
| `GET /conversations/:id?around=` (đợt 2, FR-13) | Trả một đoạn tới 500 tin, không phân trang — ngoại lệ với NFR-PERF-01 (trang tin thường: mặc định 30, tối đa 100) | Đoạn phải liền mạch từ tin được mở tới tin mới nhất; tải từng trang thì chờ nhiều lượt trước khi cuộn được tới tin | Khi đo thấy mở kết quả tìm kiếm chậm, hoặc cần mở tin xa hơn 500 tin |
| Client — xung đột giả khi sửa tin (đợt 2, FR-14) | Khi server có tin do chính tab này tạo mà client chưa kịp nhận id, và đó là câu trả lời đã xong hoặc từ hai câu bị dừng/lỗi trở lên: báo "đã thay đổi ở nơi khác", phải bấm gửi lại một lần, chữ không mất | Client không biết server đã lưu gì; đoán sai thì xoá nhầm tin | Khi có người gặp thường xuyên |
| Client — tin gửi chưa được server xác nhận (đợt 2, FR-14) | Nút sửa của tin đó bị khoá cho tới khi thử lại hoặc "Tạo lại" được nhận, hoặc bản đang lưu cho thấy tin đó. Gõ tin mới sau một lần sửa chưa tới server: tin mới thay chỗ tin gốc, tin sửa vẫn hiện nhưng không được lưu | Không biết server đã lưu chưa; sửa tin chưa lưu sẽ thành `404` | Khi có người bị kẹt |
| Khoá một-stream-mỗi-cuộc-chat (phần 2) | Khoá trong bộ nhớ tiến trình — chạy nhiều instance server thì không còn đúng | Dev và bản đầu chạy một tiến trình | Trước khi chạy > 1 instance (chuyển sang khoá DB / advisory lock) |
| `server/src/modules/auth` — refresh token | Không lưu refresh token → không thu hồi được: đăng xuất chỉ xoá cookie, token lộ còn dùng được 30 ngày, đổi mật khẩu không đăng xuất máy khác (ADR-0004) | Người dùng chọn làm JWT đơn giản trước | Trước khi mở app cho người ngoài dùng, hoặc khi làm đổi mật khẩu / quên mật khẩu |
| `server/src/app.module.ts` — rate limit (NFR-SEC-03) | Đếm trong bộ nhớ tiến trình, **theo từng route theo từng IP** (register, login, refresh mỗi cái 10 req/phút, không cộng dồn); đứng sau reverse proxy thì mọi người cùng một IP trừ khi gọi `app.set('trust proxy', …)` | Dev và bản đầu chạy một tiến trình, không có proxy | Trước khi deploy sau proxy / chạy > 1 instance (kho đếm dùng chung + `trust proxy`) |
| `server/src/modules/chat/context.ts` — ngân sách ngữ cảnh | Mọi model dùng 24 000 ký tự lịch sử, Groq 12 000, cắt bớt tin cũ nhất, không nén/tóm tắt (hai dòng ưu tiên "sau" ở Việc tiếp theo) | Người dùng quyết định: bảo thủ trước để khỏi chạm hạn mức token/phút của key miễn phí | Khi cuộc chat dài làm AI mất ngữ cảnh đáng kể, hoặc khi thêm model có hạn mức khác hẳn |
| Danh mục model miễn phí (ADR-0023) | 11 model chọn theo một lần thử ngày 26.12.2026. Model miễn phí đổi hoặc bị tắt mà app không tự biết: người dùng thấy lỗi nhà cung cấp | Không có nguồn nào báo trước cho cả 5 nhà cung cấp | Khi một model báo lỗi liên tục, hoặc trước khi coi bản đầu là hoàn tất |
| Model OpenRouter miễn phí — `PROVIDER_TIMEOUT` | Request đầu lúc model lạnh có thể quá hạn: hạn "chờ chữ đầu tiên" chỉ đếm text, thời gian model "suy nghĩ" (reasoning) cũng tính vào. Quan sát thật khi chạy live | Model `:free` không đảm bảo độ trễ; tăng hạn sẽ làm lỗi thật chậm hiện ra | Khi người dùng gặp thường xuyên, hoặc khi đổi sang model trả phí |
| Cloudflare Workers AI — thẻ hạn mức (FR-25, ADR-0022) | Hiện lượt gọi và token do server đếm theo từng model, không hiện neuron — đơn vị Cloudflare dùng để tính 10 000 miễn phí mỗi ngày, chung cho mọi model | Mỗi câu trả lời có `usage.neurons` nhưng bảng đếm `ProviderUsageDaily` chưa có cột cho nó | Khi admin cần biết chính xác còn bao nhiêu, hoặc dùng gói trả phí |
| Client — nút sao chép | `navigator.clipboard` không có ở ngữ cảnh không an toàn (HTTP, không phải localhost): sao chép thất bại âm thầm, không báo gì | Dev chạy trên localhost; deploy sẽ là HTTPS | Trước khi deploy qua HTTP hoặc khi có báo cáo |
| Dừng trước khi server tạo cuộc chat mới, rồi tạo lại | Cuộc chat mới chưa kịp có trên server → "tạo lại" báo cuộc chat không còn (cửa sổ hẹp) | Cửa sổ rất hẹp (dừng ngay giây đầu của tin đầu tiên); sửa cần đồng bộ thêm trạng thái tạo cuộc chat | Khi có người gặp, hoặc khi làm lại luồng tạo cuộc chat ở phần 3 |
| Client — tạo lại thất bại rồi khôi phục câu cũ | Nhấp nháy một khung hình khi khôi phục câu trả lời cũ sau một lần tạo lại lỗi | Chỉ là thẩm mỹ, dữ liệu đúng | Khi dọn UI chat |
| Client — dừng sát lúc server lưu xong (stop-race) | Có thể hiện câu trả lời cũ cho tới khi tải lại trang | Cửa sổ hẹp, tải lại là đúng; khoá thật cần giao thức xác nhận dừng | Khi có người gặp, hoặc khi thêm hàng đợi/resume stream |
| `POST /chat`, `POST /chat/compare` — nhịp gửi theo người dùng | Không giới hạn số request trong một khoảng thời gian: gửi dồn dập ở nhiều cuộc chat (khoá chỉ theo từng cuộc) vẫn có thể chạm hạn mức request của key dùng chung. Trần token mỗi ngày (FR-22, FR-23) đã có nhưng **chưa có tác dụng cho tới khi admin đặt**: không có trần nghĩa là không giới hạn | Bản đầu ít người dùng, đã có rate limit theo IP cho auth; con số cần chọn theo dữ liệu dùng thật | Trước khi mở app cho người ngoài dùng: đặt trần mặc định cho từng model và thêm giới hạn nhịp |
| Client — dừng sớm rồi báo "Đã trả lời xong" | Dừng trước khi có chữ nào: vùng đọc cho trình đọc màn hình vẫn thông báo "Đã trả lời xong" dù câu trả lời bị dừng | Chỉ lệch thông báo phụ trợ; nhãn "Đã dừng" trên màn hình đúng | Khi dọn a11y của khung chat |
| Khung lỗi `MODEL_UNAVAILABLE` | Khung không có nút nào (không phải lỗi gửi lại được, cũng không phải lỗi nhà cung cấp nên không có "Gửi bằng model khác") — người dùng phải tự mở bộ chọn model | Model bị gỡ khỏi danh mục là hiếm; danh sách model tải lại sẽ tự bỏ model chết | Khi model đổi thường xuyên, hoặc có người bị kẹt ở khung này |
| Kiểm tra live khung lỗi `RATE_LIMITED` / `UNAVAILABLE` | Hai khung này mới kiểm bằng test, chưa thử thật với key hỏng/hết hạn mức | Key miễn phí khó ép đúng lỗi theo ý; khung `PROVIDER_TIMEOUT` đã thấy thật | Khi có dịp key hết hạn mức, hoặc trước khi mở cho người ngoài |
| `useRenameConversation` — hai lần đổi tên chồng nhau cùng lỗi (phần 3) | Hoàn tác về tên cũ của lần đầu có thể là tên server chưa từng lưu | Chỉ lần mới nhất được hoàn tác; cần chồng yêu cầu đổi tên liên tiếp và cùng thất bại | Khi có người gặp, hoặc khi làm hàng đợi đổi tên |
| Đổi tên quá dài (phần 3) | Báo bằng toast, bản nháp đã gõ bị mất | Giữ ô sửa mở phải thêm trạng thái lỗi trong dòng; ngưỡng đã được chặn ở client | Khi dọn UX sửa tên |
| Client — rời Cài đặt khi chưa lưu chỉ dẫn (FR-15) | Hỏi trước khi rời bằng link, nút quay lại, đóng tab; **không** hỏi khi đăng xuất, hoặc khi giữ nút quay lại để nhảy nhiều trang một lúc; bấm quay lại hai lần thật nhanh mà không chạm vào trang thì Chrome có thể bỏ qua chốt chặn (chưa kiểm bằng nút thật) | App Router không có API chặn điều hướng; ba đường kia là những đường hay gặp | Khi có người mất chữ, hoặc khi Next.js có API chặn điều hướng |
| Client — hộp tạo / sửa skill (FR-16) | Bấm Esc hoặc "Huỷ" là đóng luôn, chữ đã gõ mất, không hỏi lại (bấm ra ngoài thì không đóng) | Form ngắn, Esc là thao tác có chủ ý; hỏi lại thêm một hộp thoại chồng lên hộp thoại | Khi có người mất chữ, hoặc khi có hộp thoại khác cần hỏi trước khi đóng |
| Client — chữ trả về ô chat khi tin đang sửa không còn (FR-14, FR-17) | Bản chép skill mất theo tin gốc, nên nhãn trả về gọi skill **đang có tên đó**; không còn skill nào thì mất nhãn, chữ vẫn còn | Bản chép không ra khỏi server; chỉ xảy ra khi tin gốc bị xoá hoặc sửa ở nơi khác | Khi có người gặp thường xuyên |
| Client — bấm dừng khi so sánh rồi chọn ngay (FR-20) | Client tự dựng cặp câu trả lời từ phần đã nhận, không chờ server lưu xong. Chọn trước khi server lưu (cửa sổ rất hẹp) → báo "đã thay đổi ở nơi khác" và câu hỏi hiện "Chưa có câu trả lời"; bấm "Thử lại" hoặc tải lại trang thì thấy lại cặp đó. Phần server lưu có thể dài hơn vài chữ so với màn hình | Cùng loại với stop-race ở trên; khoá thật cần giao thức xác nhận dừng | Cùng lúc với dòng stop-race |
| Client — tải lại hoặc rời trang khi so sánh đang chạy (FR-20) | Không nối lại được stream: mở lại ngay thì thấy câu hỏi với "Chưa có câu trả lời". Rời trang làm dừng cả hai câu (như câu trả lời thường) và server lưu phần đã có, nên tải lại lần nữa là thấy cặp để chọn | Câu trả lời thường cũng không nối lại được | Khi làm resume stream |
| So sánh sau khi sửa tin (FR-20) | Sửa tin luôn hỏi một model, kể cả khi đang bật so sánh | Giữ đường sửa tin (`replaceFrom`, `removes`) chỉ có một bản | Khi có người cần so sánh lại câu đã sửa |
| `GET /conversations/:id/messages` (FR-20) | Trang có thể dài hơn `limit` đúng một tin để không cắt đôi một cặp — lệch nhẹ với NFR-PERF-01 (tối đa 101) | Cắt đôi thì client phải ghép cặp qua hai trang | Khi cần giới hạn cứng |
| `GET /skills` (FR-16) | Trả hết danh sách, không phân trang — ngoại lệ với NFR-PERF-01 | Tối đa 50 skill mỗi tài khoản, và menu `/` lọc ngay trên máy | Khi nâng trần 50 |
| System prompt ngoài ngân sách 24 000 ký tự (đợt 2, FR-18, FR-19) | Chỉ dẫn riêng, chỉ dẫn + tài liệu của project và skill không tính vào ngân sách lịch sử: xấu nhất khoảng 52 000 ký tự một lượt | Trần tài liệu 20 000 ký tự đã được duyệt; chỉ project đầy tài liệu mới chạm tới (ADR-0009) | Khi có model ngữ cảnh nhỏ, hoặc project đầy tài liệu hay chạm hạn mức token/phút |
| Client — hộp thoại của project (FR-18, FR-19) | Bấm Esc hoặc "Huỷ" là đóng luôn, chữ đã gõ mất, không hỏi lại — như hộp skill | Cùng lý do với hộp skill | Cùng lúc với hộp skill |
| `POST /projects/:id/documents` — gửi lại sau khi mất phản hồi (FR-19) | Server đã lưu mà client không nhận được trả lời: thêm lại thì tài liệu được lưu **hai lần** (không có khoá idempotent, lệch với bất biến 6) | Thấy ngay trong danh sách và xoá được; trần 20 000 ký tự vẫn giữ | Khi có người gặp, hoặc khi thêm tài liệu tự động |
| Client — câu đầu gửi vào project vừa bị xoá ở tab khác (FR-18, 20) | Màn hình thành "cuộc chat không còn", chữ vừa gõ và skill mất theo; hỏi thường và so sánh như nhau | Phải xoá project đúng lúc đang gõ ở tab kia | Khi có người mất chữ |
| Client — nút dừng khi so sánh đang chờ lưu cài đặt project (FR-20) | Bấm dừng chưa có tác dụng cho tới khi lưu xong; sau đó không gửi gì đi | Chỉ xảy ra khi vừa đổi cài đặt project vừa gửi, và mạng chậm | Khi có người gặp |
| Client — model mặc định của project (FR-18) | Chọn được model khác nhưng không bỏ về "chưa đặt" được trên UI (API nhận `null`) | Bản mockup đã duyệt chỉ có bộ chọn model | Khi có người cần |
| `GET /conversations` — cursor/limit sai (phần 3) | Báo mã trường `REQUIRED` thay vì mã riêng cho con trỏ/giới hạn không hợp lệ | Client luôn gửi đúng; chỉ ảnh hưởng người gọi API trực tiếp | Khi mở API cho client khác |
| `GET /search` — từ khoá, cursor, limit sai (đợt 2) | Cũng báo mã trường `REQUIRED`, như dòng trên | Client không gửi từ khoá dưới 2 hoặc trên 100 ký tự | Cùng lúc với dòng trên |
| `GET /search` — tìm trong tin nhắn (đợt 2) | Đi qua từng cuộc chat của người dùng rồi lọc tin, Postgres không chắc dùng index trigram; từ 1–2 ký tự thì index không giúp được | Đo một lần trên máy dev với 1 000 cuộc chat, 20 000 tin (khoảng 1 500 ký tự mỗi tin): chậm nhất 100ms, trong ngưỡng NFR-PERF-02 | Khi một tài khoản vượt xa mức đó, hoặc đo thấy p95 > 300ms |
| `server/src/infrastructure/database/prisma.service.ts` — múi giờ (phát hiện ở đợt 2) | `@prisma/adapter-pg` 7.10.1 bỏ phần lệch múi giờ khi đọc và ghi `timestamptz`: phiên Postgres không ở UTC (máy dev: Asia/Bangkok) thì giá trị lưu sớm 7 giờ. App đọc lại vẫn đúng vì hai lỗi bù nhau; SQL thô dùng `now()`, chuỗi ISO và công cụ ngoài thì sai | Lỗi có từ trước, người dùng không thấy; sửa cần migration trên dữ liệu thật | Trước khi viết SQL thô so ngày giờ, hoặc trước khi chuyển DB sang máy khác. Cách sửa: `options: '-c TimeZone=UTC'` cho `PrismaPg` **kèm** một migration sửa dữ liệu cũ, chạy đúng một lần khi server đã dừng |
| Trần token là trần mềm (FR-22, ADR-0012) | Lượt đang chạy luôn chạy hết; gửi song song ở nhiều cuộc chat thì cùng vượt trần | Không biết trước câu trả lời dài bao nhiêu | Khi dùng key trả phí, hoặc thấy có người cố ý vượt |
| Token của câu bị dừng là ước tính (FR-21) | Chỉ ước tính từ chữ nhìn thấy, trong khi nhà cung cấp tính cả token suy luận ẩn → đếm thiếu. Thấy thật: câu trả lời OpenRouter 6 ký tự tốn 458 token đầu ra | Dừng rồi thì không có số của nhà cung cấp | Khi có người lợi dụng nút dừng, hoặc dùng key trả phí |
| Trang Quản trị (FR-23, FR-24) | Không ghi lại ai đã đổi trần hay quyền (ADR-0013) | Ngoài phạm vi đợt này | Khi có hơn một người quản trị cần đối chiếu |
| Client — câu hỏi bị từ chối vì hết trần (FR-22) | Câu vẫn nằm trong khung chat, không có dấu gì, tải lại thì mất | Server không lưu câu bị từ chối | Khi có người mất chữ |
| Client — "hỏi lại cả hai" bị từ chối vì hết trần (FR-20, FR-22) | Bấm thử lại sau đó chỉ hỏi một model trong khi chế độ so sánh vẫn bật | Câu hỏi có thể đã được lưu nên phải giữ lại | Khi có người gặp |
| Client — tải lại trang Quản trị khi đang có chốt "chưa lưu" | Dấu chốt còn sót trong lịch sử trình duyệt: bấm Back có thể về tab Trần thay vì trang người dùng | Cần đúng chuỗi thao tác tải lại rồi Back | Khi có người gặp |
| Client — đăng xuất | Query project, chỉ dẫn, skill có thể tải lại một lần trong lúc đang đăng xuất | Chỉ thừa một request, không hiện gì sai | Khi dọn luồng đăng xuất |
| Client — gỡ ứng dụng khi lần bật tắt trước chưa xong (FR-26) | Có thể hiện một thông báo lỗi cho ứng dụng vừa gỡ; `PATCH` bị treo thì các lần bật tắt sau của ứng dụng đó phải chờ; hai lần cùng gặp 404 thì trang chợ chậm cập nhật tới 30 giây | Dữ liệu đúng, cửa sổ hẹp | Khi có người gặp |
| Client — nút dừng khi đang chờ lưu lần bật tắt ứng dụng (FR-31) | Chưa có tác dụng cho tới khi lưu xong; sau đó không gửi gì đi — như dòng cài đặt project | Chỉ xảy ra khi vừa gạt vừa gửi, và mạng chậm | Cùng lúc với dòng cài đặt project |
| `GET /conversations/:id` và trang tin cũ (FR-28) | Gửi đủ kết quả của mọi bước dù trên màn hình đang thu gọn: một câu trả lời nhiều bước có thể thêm hơn 100 000 ký tự | Chỉ câu dùng nhiều công cụ mới chạm tới | Khi mở cuộc chat thấy chậm: chỉ tải kết quả lúc mở bước |
| `answerVersion` là số đếm (FR-29, ADR-0020) | Server chết hoặc lần lưu cuối hỏng thì bản đã lưu có thể ít lệnh hơn bản một tab đã thấy; tab khác làm thêm cho số đếm bằng lại thì tab cũ qua được kiểm tra. Chữ viết thêm cũng không đổi phiên bản, nên tab cũ tạo lại được đè lên nó | Không thêm cột; cần lỗi lưu cộng với hai tab | Khi có người gặp, hoặc khi thêm cột phiên bản vì lý do khác |
| Làm mới token và huỷ đăng nhập đang dở (FR-27) | Hàng đợi làm mới và danh sách lần đăng nhập bị huỷ nằm trong bộ nhớ một tiến trình | Dev và bản đầu chạy một tiến trình | Cùng lúc với khoá một-stream, trước khi chạy > 1 instance |
| `/plugins/callback` khi phiên đăng nhập đã hết hẳn (FR-27) | Địa chỉ kèm `code`, `state` được mang vào `/login?next=…` | Không giữ thì không hoàn tất đăng nhập được; giá trị dùng một lần, hết hạn sau 10 phút | Khi log địa chỉ của client được lưu lâu, hoặc khi review bảo mật trước deploy |
| Next dev server in địa chỉ request (FR-27) | `code`, `state` của callback hiện trên terminal dev | Chỉ máy dev, giá trị dùng một lần | Khi bật log request ở production |
| `/plugins/callback` — `history.state` (FR-27) | Ở màn huỷ hoặc lỗi, `history.state` còn giữ giá trị đăng nhập đã dùng | Đã dùng rồi, chỉ cùng origin đọc được | Khi review bảo mật trước deploy |
| Client — trang gói khi không sang được trang đăng nhập (FR-27) | Server đã tạo ứng dụng nên trang hiện "Đã cài · Quản lý" dù chưa đăng nhập | Bấm "Quản lý" thấy "Mất kết nối" và nút "Kết nối lại" | Khi có người hiểu nhầm |
| Client — dừng giữa nhiều lệnh ghi đã duyệt (FR-29) | Lệnh chưa bắt đầu cũng hiện "Không rõ đã chạy xong chưa" cho tới khi tải lại trang | Client không biết server đã tới lệnh nào; tải lại là đúng | Khi có người gặp |
| Client — thử lại so sánh khi trước nó còn khung chờ duyệt (FR-20, FR-29) | Lần đầu mất kết nối và không đọc được bản đã lưu; bấm thử lại mà bị từ chối (hết trần, model không còn) thì `ChatView` không đọc lại: câu cũ vẫn ghi "đang chờ bạn" dù có thể đã bị từ chối ở server | Cần hai lỗi liền nhau; tải lại là đúng | Khi có người gặp |
| Client — mất kết nối giữa chừng khi tạo lại, sau khi câu mới đã có chữ (`keepsOld`, FR-06) | Server đã thay câu cũ bằng câu mới, nhưng client chưa nhận được `finish` nên hiện lại câu cũ cho tới khi tải lại trang | Client không biết server đã lưu chưa | Cùng lúc với dòng stop-race |
| Skill của gói (FR-30, FR-31) | Chỉ theo công tắc chung của ứng dụng: tắt riêng trong một cuộc chat thì skill vẫn hiện và gọi được, nhưng không có công cụ | Chữ của skill nói chỗ bật lại | Khi có người gọi skill rồi không hiểu vì sao AI không làm được |
| Ứng dụng tự thêm chỉ công bố metadata ở đường dẫn khác (FR-32) | `resource_metadata` trong `WWW-Authenticate` của ứng dụng không được chuyển cho thư viện, nên ứng dụng chỉ để metadata đăng nhập ở đường dẫn riêng thì không thêm được | Ít gặp; thêm một địa chỉ do người ngoài đặt nên cần review riêng | Khi có người không thêm được một ứng dụng như vậy |
| Kết nối lại ứng dụng tự thêm không có đăng nhập (FR-32) | Chỉ hỏi lại công cụ khi bước đăng nhập báo `PLUGIN_AUTH_UNSUPPORTED`; nếu các đường dẫn `/.well-known/` của ứng dụng chuyển hướng hoặc lỗi 5xx thì báo không kết nối được, phải gỡ rồi thêm lại | Cần ứng dụng vừa lỡ trả 401 vừa có đường dẫn như vậy; đọc từ code, chưa gặp | Khi có người gặp |
| `/plugins/callback` — ứng dụng không có công cụ nào dùng được, hoặc định nghĩa công cụ quá lớn (FR-27, FR-32) | Vẫn báo lỗi chung và mời "Thử lại", dù đăng nhập lại thường cũng hỏng như vậy; chỉ trường hợp hơn 40 công cụ có câu riêng | Ít gặp; log có mã `NO_TOOLS`, `TOOLS_TOO_LARGE` | Khi có người gặp |
| `server/src/modules/plugins/plugin-auth.service.ts` | Một file hơn 600 dòng: bắt đầu, hoàn tất, làm mới và thu hồi | Chung khoá và chung quy tắc về token, tách vội dễ sót | Khi sửa đăng nhập lần tới |
| Chữ của sáu skill trong `server/marketplace/*/skills` (FR-30) | Bốn skill của Notion và Linear chưa thử với model thật | Cần tài khoản đã đăng nhập; test chỉ kiểm được dạng file và việc không nêu tên kỹ thuật của công cụ | Sau lần đăng nhập thật của phần 2 |
