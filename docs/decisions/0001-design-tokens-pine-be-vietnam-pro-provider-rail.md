# ADR-0001 · Design tokens: nền xám trung tính + xanh pine, Be Vietnam Pro, provider rail làm điểm nhấn

> **Ngày:** 2026-12-21
> **Trạng thái:** accepted
> **Liên quan:** NFR-A11Y-01 · NFR-A11Y-03 · NFR-A11Y-05

## 1. Bối cảnh

Dự án chưa có UI nào; feature đầu tiên (chatbot kiểu ChatGPT/Gemini, nhiều nhà cung cấp AI)
cần token trước khi vẽ mockup. `ui-ux-pro-max --design-system` đề xuất style "AI-Native UI",
màu tím `#7C3AED` + cyan `#0891B2` trên nền `#FAF5FF`, font Space Grotesk / DM Sans, và
page pattern "Product Demo + Features". UI hiển thị tiếng Việt.

## 2. Quyết định

Giữ style AI-Native UI và toàn bộ ràng buộc a11y/anti-pattern của `ui-ux-pro-max`. Thay màu
bằng nền xám trung tính `#F5F6F8` / bề mặt trắng, chữ `#1B1F27`, màu chính xanh pine `#24684F`.
Font: Be Vietnam Pro cho toàn bộ UI, JetBrains Mono chỉ cho code. Điểm nhấn duy nhất là
**provider rail**: vạch dọc 3px theo màu riêng của từng nhà cung cấp bên trái mỗi câu trả lời,
kèm tên model. Chi tiết trong `docs/design-system/ai-chatbot/MASTER.md`.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Tím + cyan, nền tím nhạt (đề xuất của ui-ux-pro-max) | Là mặc định của gần như mọi sản phẩm AI — không phân biệt được app này với app khác; gradient tím cũng tranh màu với provider rail |
| Space Grotesk + DM Sans (đề xuất của ui-ux-pro-max) | Cặp "tech startup" mặc định; không được chọn vì tiếng Việt. Be Vietnam Pro được thiết kế cho dấu tiếng Việt |
| Page pattern "Product Demo + Features" | Là pattern landing page; đây là app chat, không có trang giới thiệu trong v1 |
| Dùng màu thương hiệu + logo của từng nhà cung cấp | Dễ bị hiểu là sản phẩm chính thức của họ; màu thương hiệu không đảm bảo tương phản 4.5:1 |
| Nền đen + một màu accent sáng | Mặc định thứ hai của UI AI; đọc văn bản dài trên nền tối mỏi hơn |

## 4. Hệ quả

**Được:**
- Chuyển nhà cung cấp giữa cuộc chat nhìn thấy được ngay trong lịch sử.
- Dấu tiếng Việt hiển thị sạch ở cỡ 14–16px.

**Mất / phải chấp nhận:**
- Chỉ có light mode trong v1; dark mode phải thiết kế lại bảng màu provider.
- Mỗi nhà cung cấp mới cần chọn thêm một màu đạt 4.5:1 với chữ trắng và phân biệt được với màu cũ.

**Điều kiện xem lại quyết định này:** khi thêm dark mode, hoặc khi số nhà cung cấp vượt ~6 và màu không còn phân biệt được.
