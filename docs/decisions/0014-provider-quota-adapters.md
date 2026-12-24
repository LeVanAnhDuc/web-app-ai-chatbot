# ADR-0014 · Đọc hạn mức nhà cung cấp qua một lớp adapter, mỗi con số mang theo nguồn của nó

> **Ngày:** 2026-12-24
> **Trạng thái:** accepted
> **Liên quan:** FR-25 · NFR-REL-01 · ADR-0002

## 1. Bối cảnh

Admin cần biết key còn bao nhiêu. Ba nhà cung cấp cho biết theo ba cách: OpenRouter có endpoint, Groq chỉ báo trong
header của mỗi lượt gọi, Gemini không báo gì. Người dùng yêu cầu một khuôn chung để thêm nhà cung cấp sau này.

## 2. Quyết định

Lớp trừu tượng `ProviderQuotaAdapter` trả về danh sách `QuotaMetric`; mỗi chỉ số ghi `source` (`provider` hoặc `counted`), `observedAt` và
`resetsAt`. Màn hình chỉ vẽ `QuotaMetric`, không biết nhà cung cấp nào. Gemini dùng bộ đếm riêng `ProviderUsageDaily` theo ngày
Pacific, so với trần admin nhập tay. Chỉ nhà cung cấp có key và có model trong danh mục mới có thẻ; Groq chưa có model nên chưa viết adapter.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Tự đếm cho mọi nhà cung cấp | Không thấy phần app khác dùng chung key đã tiêu |
| Cộng `UsageDaily` để ra số của Gemini | Ngày UTC khác ngày Pacific: số sai suốt 8 giờ mỗi ngày; và không có các lượt lỗi |
| Lấy trang hạn mức của AI Studio | Không có API, cần đăng nhập |

## 4. Hệ quả

**Được:** thêm nhà cung cấp là thêm một lớp con, không sửa màn hình; không con số nào hiện mà thiếu nguồn.

**Mất / phải chấp nhận:**
- Số của Gemini lệch nếu key được dùng ở nơi khác; trần nhập tay có thể cũ.
- Thêm Groq sau này cần đưa header của mỗi lượt gọi tới adapter, khuôn hiện tại chưa có đường đó.

**Điều kiện xem lại quyết định này:** thêm nhà cung cấp chỉ báo hạn mức qua header, hoặc Gemini có API hạn mức.
