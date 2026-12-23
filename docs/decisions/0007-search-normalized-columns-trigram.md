# ADR-0007 · Tìm không dấu bằng cột chữ đã chuẩn hoá do server ghi, index trigram

> **Ngày:** 2026-12-23
> **Trạng thái:** accepted
> **Liên quan:** FR-12 · FR-18 · NFR-PERF-02 · NFR-PERF-04 · NFR-DATA-01

## 1. Bối cảnh

Người dùng gõ "cau hinh react" và chờ thấy "Cấu hình ESLint cho React". PostgreSQL so chữ có phân
biệt dấu, chữ cũ có thể lưu ở dạng Unicode tổ hợp (NFD, thường gặp khi dán từ macOS), và kết quả
phải in đậm đúng chữ gốc có dấu.

## 2. Quyết định

Một hàm `normalizeSearch` ở server (NFD, bỏ dấu, `đ→d`, chữ thường) dùng cho cả dữ liệu lẫn từ khoá.
Server ghi bản chuẩn hoá vào `Conversation.titleSearch` và `Message.searchText` cùng lúc với chữ gốc;
hai cột có index GIN trigram (`pg_trgm`). Mỗi từ là một điều kiện `LIKE '%từ%'` riêng, nối bằng `AND`
(`LIKE ALL(mảng)` không dùng được index này). Hàm chạy theo từng code point nên biết mỗi chữ chuẩn hoá
đến từ đâu, nhờ vậy vị trí in đậm tính trên chữ gốc. Migration điền dữ liệu cũ bằng cùng các bước viết
trong SQL, có test so hai bên.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Full-text search của PostgreSQL | Không có cấu hình tiếng Việt, không khớp một phần từ |
| Extension `unaccent` | Hàm không immutable, phải bọc lại mới index được; quy tắc bỏ dấu nằm ở DB còn phần in đậm nằm ở server, hai nơi dễ lệch nhau |
| Generated column trong DB | Cùng vấn đề hai bản quy tắc, và đổi quy tắc phải viết lại bảng |

## 4. Hệ quả

**Được:**
- Dữ liệu và từ khoá không thể lệch cách bỏ dấu; đổi quy tắc chỉ sửa một hàm và điền lại cột.
- Khớp được một phần từ, thứ tự từ bất kỳ.

**Mất / phải chấp nhận:**
- Lưu chữ gần gấp đôi, cộng index; bản sao cũng là PII.
- Chỗ nào ghi tên hoặc tin nhắn mà quên cột này thì tìm sót, không có lỗi (invariants #17).
- Từ 1–2 ký tự không dùng được index trigram. Không xếp hạng theo độ liên quan, chỉ theo thời gian.

**Điều kiện xem lại quyết định này:** cần xếp hạng theo độ liên quan hoặc tìm theo nghĩa; hoặc tìm trong tin nhắn vượt 300ms ở p95.
