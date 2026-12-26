# Gửi ảnh và file

Liên quan: FR-36 · FR-37 · FR-04 · ADR-0027 · NFR-SEC-01 · NFR-SEC-02 · bất biến 5, 9, 15, 19

## Mục tiêu

Hỏi AI về một tấm ảnh, một file PDF hay một file chữ ngay trong chat.

**Không làm:** PDF scan (không có chữ), Word/Excel, âm thanh, video, AI tạo ảnh, file trong project (đã có FR-19).

## Hành vi

- Thêm bằng menu "+", dán, hoặc kéo thả. Nhiều nhất 4 file mỗi tin, 10 MB mỗi file. Vẫn phải gõ câu hỏi.
- **Ảnh** (PNG, JPEG, WebP, GIF): thu nhỏ còn tối đa 1568px ngay trên máy, việc này cũng xoá vị trí chụp. Chỉ model đọc được ảnh mới dùng được: Gemini 3.5 và 3.1 Flash-Lite, Gemma 4 (Cloudflare, Vaaya), DeepSeek V4.1 Flash. Khi ô chat có ảnh, model khác bị mờ và ghi "Không xem được ảnh".
- **PDF và file chữ** (.txt, .md, .csv, .json, file code): server lấy chữ ra, dùng được với mọi model. Lấy 40 000 ký tự đầu; dài hơn thì ghi rõ đã cắt. PDF không có chữ thì báo và không nhận.
- Tin đã gửi hiện ảnh nhỏ (bấm để xem lớn) và tên file. Sửa tin thì giữ file, có thể bỏ bớt nhưng không thêm file mới. Xoá cuộc chat thì xoá luôn file.
- Tự chuyển model (FR-34) chỉ chọn model đọc được ảnh khi câu hỏi có ảnh. So sánh: cả hai model phải đọc được ảnh. Tạo lại câu trả lời cho câu hỏi có ảnh cũng vậy.

## Cách làm

- `POST /attachments` (một file là cả body, xem ADR-0027) → `id`; tin nhắn gửi kèm `attachments: id[]`. Server nối file với tin trong cùng giao dịch lưu tin.
- Bảng `Attachment` trong PostgreSQL: ảnh giữ nội dung, PDF và file chữ chỉ giữ chữ đã lấy ra. Khoá ngoại tới tin nhắn, xoá theo. File tải lên mà không gửi thì dọn sau 24 giờ, vào lần tải lên kế tiếp của người đó. Tối đa 200 MB mỗi tài khoản, tính theo phần thật sự lưu.
- `GET /attachments/:id/content` chỉ cho chủ file; client tải bằng `fetch` có phiên đăng nhập.
- Server nhận dạng ảnh theo nội dung, không theo tên. Đọc PDF trong tiến trình riêng, giới hạn 15 giây, 200 trang và 400 MB bộ nhớ.
- **Ngữ cảnh:** chữ của file dùng chung phần `referenceChars` với artifact, file mới nhất trước. File của câu hỏi hiện tại được thêm tối đa nửa ngân sách chat; vẫn không đủ thì cắt và ghi rõ. Ảnh: gửi 4 ảnh gần nhất; ảnh cũ hơn, hoặc khi model không xem được ảnh, thay bằng một câu báo ở đó từng có ảnh.
- Nội dung file là dữ liệu, không phải mệnh lệnh: đặt trong thẻ riêng như tài liệu project.

## Kiểm

Quyền sở hữu ở mọi đường; sai loại, quá lớn, quá số lượng, PDF không chữ, PDF hỏng; sửa tin giữ file; xoá cuộc chat xoá file; không ghi tên file hay nội dung vào log; thử thật cả 5 model đọc ảnh.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Nơi lưu | PostgreSQL: chưa chốt nơi triển khai, sao lưu một chỗ | Kho file S3/R2: hợp hơn khi có nhiều người dùng |
| Đọc PDF | Server lấy chữ: mọi model dùng được | Gửi nguyên PDF: chỉ vài model nhận, tốn token |
| Giới hạn | 4 file, 10 MB, 40 000 ký tự, 200 MB/tài khoản | Cao hơn: dễ chạm hạn mức token miễn phí |
| File gốc của PDF | Không giữ, chỉ giữ chữ | Giữ để tải lại: tốn chỗ, chưa ai cần |
| Lúc tải lên | Ngay khi chọn file | Khi bấm gửi: phải đợi lâu hơn và báo lỗi muộn |
| Model không xem được ảnh | Chặn gửi kèm lý do; ở các câu sau thì thay ảnh bằng câu báo | Tự đổi model: người dùng không biết ai trả lời |
| Thêm file khi sửa tin | Chưa có, chỉ bỏ bớt | Có: thêm một ô tải lên thứ hai |
| Tải lên quá nhanh | Tối đa 40 lần mỗi phút và 6 file cùng lúc mỗi tài khoản | Không giới hạn: một người chiếm hết chỗ đọc PDF |
