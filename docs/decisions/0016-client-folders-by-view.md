# ADR-0016 · Chia `client/src` theo màn hình và theo tầng dùng chung

> **Ngày:** 2026-12-25
> **Trạng thái:** accepted
> **Liên quan:** ADR-0002 · ADR-0015 · NFR-I18N-01

## 1. Bối cảnh

`client/lib` có 64 file phẳng, trộn lời gọi API, hook và hàm thuần. `components/settings/load-state` lại được trang
quản trị và project dùng. Người viết app này còn có `web-app-ducker-id`, client của nó chia theo `views/`.

## 2. Quyết định

Theo khung của `web-app-ducker-id`, để hai dự án đọc giống nhau:

| Thư mục | Chứa gì |
| --- | --- |
| `app/` | Route mỏng: metadata, kiểm quyền, dữ liệu lấy ở server |
| `views/<Trang>/` | Một màn hình |
| `layouts/` | Khung app, khung đăng nhập, cổng phiên |
| `components/` | Thứ có từ hai nơi dùng trở lên. `Chat/` ở đây vì ba màn hình dùng nó. `ui/` là shadcn, giữ tên file gốc |
| `contexts/` · `hooks/` | Context và hook dùng chung; hook React Query nằm ở đây |
| `requests/` | Gọi API, một file mỗi tính năng |
| `libs/` · `constants/` | Hàm không phụ thuộc React Query · query key |
| `locales/vi/` | Chuỗi hiển thị, một file mỗi namespace |

Một thư mục lớn tự chia thành `mains/` (khối lớn), `components/` (mảnh nhỏ), `hooks/`, `libs/`; chỉ tạo khi có file.
Component là `TenComponent/index.tsx`, export có tên, test nằm cạnh: `TenComponent.test.tsx`.

Import đi một chiều: `app` → `views` → `layouts`, `components` → `contexts`, `hooks` → `requests` → `libs`, `constants`.
Một view không import view khác, và không ai import vào phần bên trong của thư mục khác. ESLint chặn cả hai.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| `features/<tên>/` | Cũng tốt, nhưng khác dự án kia mà không được thêm gì ở cỡ này |
| Chép nguyên quy tắc của dự án kia | `types/`, `forms/`, `dataSources/`, `Custom*`, axios, Zustand không giải quyết vấn đề nào ở đây; kiểu dùng chung đã có `shared` |
| Export default | Nhiều file export hơn một thứ, và export có tên giữ được tên khi đổi chỗ |

## 4. Hệ quả

**Được:**
- Biết code mới đặt ở đâu, và lint báo ngay khi import ngược tầng.

**Mất / phải chấp nhận:**
- Trình soạn thảo mở nhiều tab cùng tên `index.tsx`.
- `docs/specs/` và ADR cũ vẫn ghi đường dẫn lúc viết. `git log` của một file cần `--follow`.

**Điều kiện xem lại quyết định này:** khi một view cần dùng lại phần lớn của view khác.
