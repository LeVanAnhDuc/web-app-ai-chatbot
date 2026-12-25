# ADR-0017 · Gói ứng dụng là thư mục trong repo

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** FR-26 · FR-30

## 1. Bối cảnh

Người dùng muốn một chợ ứng dụng như Claude Code: mỗi món gồm kết nối MCP và skill. Nội dung của gói đi
thẳng vào chỉ dẫn của AI và quyết định công cụ nào được tự chạy, nên sửa sai là ảnh hưởng mọi tài khoản.

## 2. Quyết định

Mỗi gói là một thư mục `server/marketplace/<id>/` gồm `plugin.json` và `skills/*.md`, đọc và kiểm lúc server khởi
động. DB chỉ giữ ai đã cài gì. Gói liệt kê đích danh công cụ được dùng, kèm mức đọc / ghi / xoá do mình ghi.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Gói trong DB, admin soạn trên UI | Không có bước xem lại; thêm màn hình soạn gói cho khoảng 4 gói |
| Chợ từ repo Git, nhiều chợ | Phải tải, lưu, theo dõi phiên bản, kiểm duyệt; skill lạ vào thẳng chỉ dẫn của AI |
| Tin mức đọc / ghi do server MCP khai | Lời khai do bên ngoài kiểm soát, không dùng làm ranh giới an toàn |

## 4. Hệ quả

**Được:**
- Mọi thay đổi của chợ đi qua PR; người đã cài luôn dùng bản mới nhất.
- Ứng dụng thêm công cụ mới thì không tự xuất hiện trong chat.

**Mất / phải chấp nhận:**
- Thêm hoặc sửa gói phải deploy.
- Ứng dụng đổi tên công cụ thì phải sửa gói theo.

**Điều kiện xem lại quyết định này:** cần thêm gói thường xuyên, hoặc cho người khác đóng góp gói.
