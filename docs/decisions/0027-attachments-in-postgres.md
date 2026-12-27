# ADR-0027 · File gửi kèm: lưu trong PostgreSQL, tải lên bằng body thô, server lấy chữ

> **Ngày:** 2026-12-26
> **Trạng thái:** accepted, phần "PDF chỉ giữ chữ" được thay bởi [ADR-0031](0031-keep-originals.md)
> **Liên quan:** FR-36 · FR-37 · NFR-SEC-01 · ADR-0005

## 1. Bối cảnh

Người dùng cần hỏi về ảnh, PDF và file chữ. Chỉ vài model miễn phí xem được ảnh, gần như không model nào nhận PDF. API đang chỉ nhận JSON để chặn CSRF (ADR-0005), nơi triển khai chưa chốt.

## 2. Quyết định

- Bảng `Attachment` trong PostgreSQL. Ảnh giữ nguyên nội dung; PDF và file chữ chỉ giữ chữ đã lấy ra, không giữ file gốc.
- `POST /attachments` nhận một file làm cả body, `Content-Type: application/octet-stream`, tên nằm trong header `X-File-Name`. Form HTML không gửi được kiểu này, trang khác phải qua CORS preflight, nên hàng rào của ADR-0005 còn nguyên. `requestGuard` chỉ mở kiểu này cho đúng route đó.
- Loại file xét theo nội dung. PDF đọc bằng `unpdf` trong một tiến trình riêng, không có biến môi trường: 15 giây, 200 trang, 400 MB bộ nhớ của cả tiến trình. Hai file một lúc, nhiều nhất 12 file chờ, quá thì trả 429.
- Ảnh luôn được trình duyệt vẽ lại thành PNG hoặc JPEG; server chỉ nhận hai loại này và kiểm file còn nguyên.
- Model nhận ảnh khai `images: true` trong `models.config.ts`, chỉ sau khi đã thử thật.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Kho file S3/R2 | Thêm một dịch vụ và một chỗ phải dọn khi xoá chat, trong khi chưa chốt nơi triển khai |
| `multipart/form-data` | Form của trang khác gửi được mà không cần preflight |
| Base64 trong JSON của tin nhắn | Phải nâng giới hạn JSON 1 MB cho mọi route |
| Gửi nguyên PDF cho model | Chỉ vài model nhận, tốn token |
| Đọc PDF ngay trong tiến trình chính | Một file xấu làm cả server đứng |
| Đọc PDF trong `worker_threads` | Giới hạn bộ nhớ của worker không tính phần PDF.js giải nén: PDF 900 KB làm server tăng 1,9 GB |

## 4. Hệ quả

**Được:** file xoá theo tin nhắn bằng khoá ngoại, sao lưu một chỗ, file chữ dùng được với mọi model.

**Mất / phải chấp nhận:**
- Database lớn lên theo ảnh, tối đa 200 MB mỗi tài khoản.
- Không tải lại được PDF gốc. PDF scan không đọc được.
- Ảnh được gửi cho nhà cung cấp của model đang chọn.

**Điều kiện xem lại quyết định này:** database phình vì ảnh, hoặc cần đọc PDF scan.
