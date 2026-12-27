# Danh mục chức năng

> **Trả lời:** Hệ thống có những chức năng nào, mỗi cái đang ở trạng thái gì?
> **Trạng thái:** 🟡 một phần — FR-01…26, 28, 30…55 xong; FR-27, 29 đang
> **Cập nhật:** 2026-12-27 · commit —
> **Cập nhật khi:** brainstorm ra chức năng mới (cấp FR mới) · một FR chuyển trạng thái

<!-- CÁCH ĐIỀN
Chỉ LIỆT KÊ. Một dòng một chức năng, tên ngắn. Cách làm thuộc tài liệu thiết kế
của feature, không thuộc đây.

ID cấp tăng dần, không tái dùng, không xoá. Bỏ một chức năng thì đổi trạng thái
thành (bỏ) và giữ số — vì commit và test cũ vẫn tham chiếu ID đó.

Trạng thái: chưa · đang · xong · (bỏ)

KHÔNG chứa: cách hiện thực, ngưỡng phi chức năng (-> nfr.md), lý do chọn giải pháp
(-> decisions/).
-->

Bản đầu chia 3 phần, làm lần lượt: **1 · khung + đăng nhập** (FR-01…03) → **2 · chat** (FR-04…07, FR-11) → **3 · lịch sử** (FR-08…10).

Đợt 2 (`docs/specs/wave-2/design.md`): **A · tìm kiếm** (FR-12) · **B · tin nhắn** (FR-13, 14) · **C · chỉ dẫn + skill** (FR-15…17) → **D · project** (FR-18, 19) · **E · so sánh** (FR-20).

Mức dùng và quản trị (`docs/specs/usage/design.md`): FR-21…25.

Ứng dụng (`docs/specs/plugins/design.md`), ba phần: **1 · chợ + công cụ đọc** (FR-26, 28, 31) → **2 · đăng nhập + duyệt** (FR-27, 29) → **3 · skill + địa chỉ riêng** (FR-30, 32).

Đợt 3: FR-33 (`docs/specs/artifacts/`) → FR-34 (`model-fallback/`) → FR-35 (`web-search/`) → FR-36, 37 (`attachments/`).

Đợt 4, chín phần: FR-38, 39 (`docs/specs/console/`) → chế độ tối → Anh/Việt → artifact theo thiết bị và sửa code → file của tôi → đọc Word, Excel → sửa Word, Excel → giọng nói → chia sẻ.

| ID | Chức năng | Thuộc luồng | Trạng thái |
| --- | --- | --- | --- |
| FR-01 | Đăng ký bằng email + mật khẩu | US-01 | xong |
| FR-02 | Đăng nhập, đăng xuất, giữ phiên đăng nhập | US-01 | xong |
| FR-03 | Khung app sau đăng nhập: thanh bên / ngăn kéo, trang chỉ vào được khi đã đăng nhập | US-01 | xong |
| FR-04 | Chat với AI, câu trả lời chạy dần, hiển thị markdown + code | US-02 | xong |
| FR-05 | Chọn nhà cung cấp / model, đổi giữa cuộc chat | US-02 | xong |
| FR-06 | Dừng câu trả lời đang chạy, tạo lại câu trả lời | US-02 | xong |
| FR-07 | Báo lỗi nhà cung cấp (hết hạn mức, quá thời gian, mất mạng) kèm thử lại / gửi bằng model khác | US-02 | xong |
| FR-08 | Lưu cuộc chat theo tài khoản, liệt kê theo ngày, mở lại | US-03 | xong |
| FR-09 | Tự đặt tên cuộc chat từ tin nhắn đầu, đổi tên | US-03 | xong |
| FR-10 | Xoá cuộc chat, có xác nhận | US-03 | xong |
| FR-11 | Gợi ý câu hỏi ở cuộc chat mới | US-02 | xong |
| FR-12 | Tìm theo tên project, tên cuộc chat và nội dung tin nhắn (đủ từ, không cần dấu), mở đúng tin | US-03 | xong |
| FR-13 | Mở cuộc chat chỉ tải tin mới nhất, cuộn lên tải tin cũ | US-03 | xong |
| FR-14 | Sửa tin nhắn đã gửi rồi hỏi lại | US-02 | xong |
| FR-15 | Chỉ dẫn riêng của tài khoản, áp dụng cho mọi model | US-02 | xong |
| FR-16 | Tạo, sửa, xoá skill | US-02 | xong |
| FR-17 | Dùng skill cho một tin nhắn bằng lệnh `/` | US-02 | xong |
| FR-18 | Project: chỉ dẫn, model mặc định và cuộc chat riêng, ngữ cảnh độc lập | US-04 | xong |
| FR-19 | Tài liệu của project (dán chữ hoặc file .txt/.md) | US-04 | xong |
| FR-20 | So sánh hai model trên cùng một câu hỏi, chọn một câu để chat tiếp | US-05 | xong |
| FR-21 | Xem mức dùng của mình: token hôm nay theo model, lịch sử 30 ngày | US-06 | xong |
| FR-22 | Chặn khi hết trần token trong ngày của một model, gửi được bằng model khác | US-06 | xong |
| FR-23 | Admin đặt trần token mỗi ngày: mặc định theo model và riêng từng tài khoản | US-07 | xong |
| FR-24 | Admin xem danh sách tài khoản, mức dùng của từng người, cấp / gỡ quyền admin | US-07 | xong |
| FR-25 | Admin xem hạn mức còn lại của key ở từng nhà cung cấp | US-07 | xong |
| FR-26 | Chợ ứng dụng: xem, cài vào tài khoản, bật tắt, gỡ | US-08 | xong |
| FR-27 | Đăng nhập ứng dụng ngoài, ngắt và kết nối lại | US-08 | đang |
| FR-28 | AI dùng công cụ của ứng dụng khi trả lời, hiện từng bước | US-08 | xong |
| FR-29 | Quyền từng công cụ (tự chạy, hỏi trước, chặn) và duyệt ngay trong chat | US-08 | đang |
| FR-30 | Skill đi kèm ứng dụng, gọi bằng `/ung-dung:ten` | US-08 | xong |
| FR-31 | Bật tắt ứng dụng riêng cho một cuộc chat | US-08 | xong |
| FR-32 | Thêm ứng dụng bằng địa chỉ MCP riêng | US-08 | xong |
| FR-33 | Artifact: xem trang HTML, hình SVG AI viết chạy thật, theo phiên bản | US-09 | xong |
| FR-34 | Model khác trả lời thay khi model đã chọn quá tải, hết hạn mức hoặc quá chậm | US-02 | xong |
| FR-35 | AI tìm và đọc trang web khi trả lời, ghi nguồn; bật tắt theo từng cuộc chat | US-02 | xong |
| FR-36 | Gửi ảnh kèm câu hỏi cho model xem được ảnh | US-02 | xong |
| FR-37 | Gửi PDF có chữ và file chữ kèm câu hỏi, dùng với mọi model | US-02 | xong |
| FR-38 | Quản trị: trang Tổng quan với số liệu và biểu đồ 30 ngày của cả app | US-07 | xong |
| FR-39 | Layout riêng cho Quản trị và Cài đặt, có nút về trang chat | US-07 | xong |
| FR-40 | Chế độ sáng, tối hoặc theo máy | US-01 | xong |
| FR-41 | Giao diện tiếng Anh hoặc tiếng Việt | US-01 | xong |
| FR-42 | Xem artifact ở cỡ điện thoại, máy tính bảng, máy tính hoặc cỡ tự chọn | US-09 | xong |
| FR-43 | Sửa code của artifact thành bản mới; AI làm tiếp từ bản đó | US-09 | xong |
| FR-44 | Danh sách file đã gửi, dung lượng đã dùng, link tới cuộc chat | US-10 | xong |
| FR-45 | Xem lại file: ảnh, trang PDF, chữ AI đọc được; tải bản gốc | US-10 | xong |
| FR-46 | Xoá file đã gửi, có hỏi lại | US-10 | xong |
| FR-47 | Gửi file Word (.docx) và Excel (.xlsx) kèm câu hỏi, dùng với mọi model | US-02 | xong |
| FR-48 | Xem file Word và Excel ngay trong app | US-10 | xong |
| FR-49 | Nhờ AI sửa hoặc tạo file Word, Excel trong cuộc chat | US-11 | xong |
| FR-50 | Tự sửa file Word, Excel ngay trong app | US-11 | xong |
| FR-51 | Xem, tải và dùng lại các phiên bản của file | US-11 | xong |
| FR-52 | Nói thành chữ trong ô nhập, tiếng Việt và tiếng Anh | US-02 | xong |
| FR-53 | Đọc to câu trả lời, bấm để dừng | US-02 | xong |
| FR-54 | Chia sẻ cuộc chat hoặc một trang bằng link: ai có link cũng xem được, chỉ đọc, nội dung đến lúc chia sẻ | US-12 | xong |
| FR-55 | Xem mọi link đang bật, cập nhật nội dung, tắt link | US-12 | xong |
