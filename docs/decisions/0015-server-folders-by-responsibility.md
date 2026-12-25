# ADR-0015 · Chia `server/src` thành `modules`, `common`, `infrastructure`, `config`

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** ADR-0002

## 1. Bối cảnh

`server/src` có 16 thư mục nằm ngang hàng: nghiệp vụ (`chat`, `usage`) lẫn với hạ tầng (`prisma`) và đồ dùng chung
(`common`). `server/test` có 25 file test nằm phẳng. Càng thêm tính năng càng khó biết code mới nên đặt ở đâu.

## 2. Quyết định

| Thư mục | Chứa gì |
| --- | --- |
| `modules/<tên>/` | Một module nghiệp vụ; DTO nằm trong `dto/` của nó. Guard và decorator của một module ở lại module đó |
| `common/` | Đồ dùng chung không có nghiệp vụ: `exceptions/`, `filters/`, `middleware/`, `validation/` |
| `infrastructure/` | Kết nối ra hệ thống ngoài: `database/` (Prisma) |
| `config/` | Đọc và kiểm biến môi trường |
| `health/` | Kiểm tra server còn sống, không phải nghiệp vụ |

`common`, `config` và `infrastructure` không import từ `modules`. Test đơn vị nằm cạnh code; test e2e nằm trong
`server/test/<module>/`. Chỉ tạo thư mục khi có file để đặt vào.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Giữ phẳng | Nghiệp vụ và hạ tầng lẫn nhau, danh sách dài thêm theo từng tính năng |
| Chia theo loại file (`controllers/`, `services/`) | Một tính năng bị xé ra nhiều nơi, trái cách chia module của NestJS |
| Clean Architecture nhiều tầng trong mỗi module | Quá nhiều file trung gian so với cỡ của app |

## 4. Hệ quả

**Được:**
- Nhìn tên thư mục là biết code mới đặt ở đâu.

**Mất / phải chấp nhận:**
- Đường dẫn trong `docs/specs/` và trong comment của migration cũ vẫn là đường dẫn lúc viết. Migration đã chạy thì không sửa được vì Prisma kiểm checksum.
- `git log` của một file cần `--follow` để thấy lịch sử trước khi chuyển.

**Điều kiện xem lại quyết định này:** khi một module lớn tới mức cần tách thành service chạy riêng.
