# Chia sẻ bằng link

Liên quan: FR-54 · FR-55 · US-12 · ADR-0035 · ADR-0024 · bất biến 36, 41 · NFR-SEC-01

## Mục tiêu

Gửi một cuộc chat, hoặc chỉ một trang AI viết, cho người không có tài khoản xem.

**Không làm ở phần này:** người xem chat tiếp, bình luận, link có mật khẩu hoặc tự hết hạn, đếm lượt xem.

## Hành vi

- Nút **Chia sẻ** ở đầu cuộc chat, và ở khung xem trang. Hai loại link độc lập.
- Chưa bấm "Tạo link" thì chưa có gì được chia sẻ.
- Link chỉ có nội dung **đến lúc tạo**. Muốn thêm phần mới thì bấm "Cập nhật nội dung", địa chỉ giữ nguyên.
- Link của trang chỉ có một bản, không có cuộc chat. Nếu link đang hiện bản khác với bản đang mở, hộp thoại nói rõ và mời cập nhật. Phần sửa chưa lưu không được chia sẻ.
- Cập nhật chỉ áp dụng cho link còn mở. Link đã tắt ở nơi khác thì không tự mở lại, phải bấm "Tạo link".
- Ảnh và file ẩn sẵn, người xem chỉ thấy số lượng. Có công tắc để kèm theo.
- "Tắt link" làm địa chỉ hỏng ngay và vĩnh viễn. Tạo lại thì có địa chỉ mới. Xoá cuộc chat cũng tắt link.
- Cài đặt → **Link đã chia sẻ** liệt kê mọi link đang bật.
- Người xem: đọc, mở trang, sao chép code, tải file được chia sẻ. Không cần đăng nhập.

## Người xem không bao giờ nhận

Email chủ tài khoản, chỉ dẫn, skill, project, tham số và kết quả của ứng dụng hay tìm web, chữ AI đọc từ file, câu trả lời bị bỏ khi so sánh, lỗi của nhà cung cấp.

## Cách làm

- Bảng `Share` giữ **bản chụp** của nội dung (ADR-0035), địa chỉ `/s/<token>` với token ngẫu nhiên 256 bit.
- `POST /conversations/:id/shares` tạo hoặc cập nhật · `GET /shares` · `DELETE /shares/:id` cho chủ.
- `GET /shared/:token` và `/shared/:token/files/:id` cho mọi người, `no-store`, 240 lần mỗi phút mỗi địa chỉ IP.
- Trang được chia sẻ chạy trong cùng khung kín như trong app, kèm dòng nhắc trang không phải của AI Chatbot.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Giữ nội dung | Chép một bản lúc chia sẻ | Ghi mốc rồi đọc cuộc chat gốc: sửa hay tạo lại tin nhắn cũ sẽ làm link đổi theo |
| Cập nhật | Người dùng tự bấm, giữ địa chỉ | Tự theo cuộc chat: dễ lộ tin nhắn mới |
| Ảnh và file | Có công tắc kèm theo, mặc định tắt | Không bao giờ kèm |
| File AI tạo | Không có trong link cuộc chat | Kèm theo như file người dùng gửi |
| Bước dùng ứng dụng, mục nguồn | Bỏ hẳn; link nằm trong câu trả lời vẫn còn | Hiện tên bước |
| Cuộc chat rất dài | 500 tin nhắn cuối, có dòng báo | Từ chối chia sẻ |
| Tên người chia sẻ | Không hiện | Hiện email |
| Máy tìm kiếm | Yêu cầu không lập chỉ mục | Để mặc định |
| Tắt link | Tắt ngay, không hỏi lại | Hộp thoại xác nhận |
