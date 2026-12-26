# Tài liệu dự án `web-app-ai-chatbot`

## Bản đồ

<!-- BEGIN:auto — bảng giờ cập nhật tay: đổi header của file nào thì sửa dòng của file đó ở đây. -->
| File | Trả lời câu hỏi | Trạng thái | Cập nhật khi |
| --- | --- | --- | --- |
| [`01-product/overview.md`](01-product/overview.md) | Sản phẩm này là gì, cho ai, và **KHÔNG** làm gì? | 🟡 một phần — §6 chưa có chỉ số, trần chi phí hạ tầng chưa chốt | định vị đổi · thêm/bớt một Non-Goal · trần chi phí đổi |
| [`01-product/journeys.md`](01-product/journeys.md) | Người dùng đi qua những luồng nào từ đầu đến cuối? | 🟢 đủ cho bản đầu | có luồng người dùng mới · một luồng cũ đổi bản chất |
| [`01-product/glossary.md`](01-product/glossary.md) | Khái niệm này gọi là gì trong code, và hiện ra sao trên UI… | 🟡 một phần — có `User`, `Conversation`, `Message`, `Provider`, `Model` (phần 2), danh sách lịch sử chat (phần 3), tìm kiếm, chỉ dẫn riêng, skill, project, tài liệu và so sánh (đợt 2), mức dùng, trần, admin và hạn mức nhà cung cấp, ứng dụng (kết nối, quyền, duyệt, skill của gói, ứng dụng tự thêm) | xuất hiện một khái niệm nghiệp vụ mới trong code hoặc UI |
| [`02-requirements/scope.md`](02-requirements/scope.md) | Hệ thống có những chức năng nào, mỗi cái đang ở trạng thái… | 🟡 một phần — FR-01…26, 28, 30…35 xong; FR-27, 29 đang | brainstorm ra chức năng mới (cấp FR mới) · một FR chuyển t… |
| [`02-requirements/nfr.md`](02-requirements/nfr.md) | Ngưỡng nào áp cho **mọi** feature, để không phải nhắc lại … | 🟡 mặc định đề xuất, chưa rà theo dự án | thêm loại tài nguyên mới · thêm nhóm người dùng · sau sự c… |
| [`03-design/architecture.md`](03-design/architecture.md) | Hệ thống ghép lại thế nào, ranh giới giữa các phần ở đâu? | 🟡 một phần — thiết kế đã chốt; code phần 1 (auth + khung app) và phần 2 (module `ai`, `chat`, `conversations` ở mức đọc một cuộc chat) và phần 3 (`conversations` liệt kê phân trang theo con trỏ, đổi tên, xoá) đã có; đợt 2 thêm `search`, phân trang tin nhắn, sửa tin, `settings`, `skills`, `projects`, so sánh hai model; mức dùng thêm `usage`, `quota`, `admin`; ứng dụng phần 1 thêm `plugins`, phần 2 thêm đăng nhập và duyệt công cụ, phần 3 thêm skill của gói và ứng dụng thêm bằng địa chỉ | thêm/bỏ một module hoặc service · đổi cách hai module nói … |
| [`03-design/invariants.md`](03-design/invariants.md) | Sửa gì thì hệ thống sai **âm thầm** — test vẫn xanh mà kết… | 🟡 mặc định đề xuất, chưa rà theo dự án | phát hiện một bất biến mới — thường là ngay sau khi ai đó … |
| [`04-state/backlog.md`](04-state/backlog.md) | Đang làm gì, tiếp theo làm gì, và đang nợ những gì? | 🟡 một phần | bắt đầu/kết thúc một việc · brainstorm ra việc mới · cố ý … |
| [`decisions/`](decisions/README.md) | Tại sao lại làm thế này? | 26 ADR | mỗi quyết định kỹ thuật |
| [`../.env.example`](../.env.example) | cần biến nào để chạy được dự án này? | ⚪ chỉ là con trỏ tới `server/.env.example` và `client/.env.example` (mỗi phía một file) | code đọc một biến mới (process.env.X / os.getenv / os.Gete… |
<!-- END:auto -->

🔴 chưa điền · 🟡 một phần · 🟢 đủ · ⚪ chưa áp dụng

Bảng trên được duy trì bằng tay: đổi header của file nào thì cập nhật dòng của file đó ở đây. **File là nguồn đúng** — khi bảng và header lệch nhau, header thắng.

## Quy ước ID — truy vết bằng `grep`, không bằng trí nhớ

| Tiền tố | Nghĩa | Nguồn |
| --- | --- | --- |
| `US-01` | luồng người dùng | [`01-product/journeys.md`](01-product/journeys.md) |
| `FR-01` | chức năng | [`02-requirements/scope.md`](02-requirements/scope.md) |
| `NFR-PERF-01` | ngưỡng phi chức năng | [`02-requirements/nfr.md`](02-requirements/nfr.md) |
| `ADR-0001` | quyết định kỹ thuật | [`decisions/`](decisions/README.md) |

- ID **không tái dùng, không xoá**. Bỏ một mục thì đổi trạng thái thành `(bỏ)`, giữ số.
- Tài liệu thiết kế của feature, commit message và test **tham chiếu ID**, không chép nội dung sang.
- Truy vết một yêu cầu: `grep -rn "NFR-PERF-01" .`
- Một ID được nhắc ở đâu đó phải có trong file nguồn của nó — kiểm bằng `grep`, không còn script nào kiểm hộ.
