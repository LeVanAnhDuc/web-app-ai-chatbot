# ADR-0035: Link chia sẻ giữ một bản chụp

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-54 · FR-55 · US-12 · ADR-0024 · bất biến 41

## Bối cảnh

Người có link chỉ được thấy nội dung đến lúc chia sẻ, không cần đăng nhập, và chủ tắt được bất cứ lúc nào. Tin nhắn trong app sửa được, tạo lại được, và chứa cả dữ liệu lấy từ ứng dụng ngoài.

## Quyết định

Lúc chia sẻ, server chép tiêu đề, chữ của tin nhắn và bản sửa của trang vào `Share.content`. Route công khai chỉ đọc bản chép này. Hàm chép nêu tên từng trường được lấy, nên cột mới thêm sau này không tự lọt ra.

Token 256 bit là chìa khoá duy nhất. Tắt link là xoá dòng đó.

## Các phương án đã cân nhắc

- **Lưu mốc `seq` rồi đọc cuộc chat gốc:** tiết kiệm chỗ, nhưng sửa một tin nhắn cũ sẽ đổi nội dung link, và mỗi lần đọc phải lọc lại dữ liệu nhạy cảm.
- **Dùng `id` cuộc chat làm địa chỉ:** không đổi được địa chỉ sau khi tắt.

## Hệ quả

- Nội dung tồn tại hai nơi. Xoá cuộc chat xoá luôn bản chụp (cascade); xoá một tin nhắn thì không, phải bấm cập nhật hoặc tắt link.
- File không được chép: xoá file thì link cũng mất file đó.
- Token lưu nguyên văn để chủ xem lại được địa chỉ. Ai đọc được database thì đọc được cả nội dung.
- Trang người lạ viết hiện trên tên miền của app. Khung kín chặn gửi dữ liệu ra ngoài; dòng nhắc trên trang giúp người xem không nhầm.
