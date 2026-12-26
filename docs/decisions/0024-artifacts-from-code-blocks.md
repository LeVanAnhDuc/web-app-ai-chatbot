# ADR-0024 · Artifact nhận diện từ khối code, chạy trong khung cách ly

> **Ngày:** 2026-12-26
> **Trạng thái:** accepted
> **Liên quan:** FR-33 · FR-04 · ADR-0023 · NFR-SEC-02

## 1. Bối cảnh

Người dùng muốn thấy trang HTML AI viết chạy thật. HTML đó không đáng tin: AI có thể chép lại script từ tài liệu hay trang web nó đọc. Bốn model không dùng được công cụ (ADR-0023).

## 2. Quyết định

- Trang là khối ` ```html ` chứa cả trang, hoặc hình ` ```svg `, trong chữ của câu trả lời. `shared/src/artifacts.ts` tìm chúng cho cả hai phía. Không có bảng riêng; các bản cùng `<title>` là phiên bản của nhau.
- Khung `iframe` dùng `srcdoc` với `sandbox="allow-scripts allow-forms"`, **không** `allow-same-origin`. `allow-forms` chỉ để sự kiện `submit` chạy; `form-action 'none'` chặn việc gửi đi.
- CSP chèn trước nội dung trang: không gọi mạng, không ảnh ngoài, thư viện chỉ từ 4 CDN và Google Fonts, không WebRTC. App gửi `frame-src 'none'` để khung không chuyển được sang địa chỉ khác.
- Đoạn mã của app chạy trước trang: bộ nhớ tạm thay `localStorage` (không có origin thì trình duyệt báo lỗi và nhiều trang dừng ở đó), và xử lý link trong trang.
- Trang mới nhất được gửi lại cho model ngoài ngân sách `contextChars`, tối đa `referenceChars`; bản cũ thành một dòng ghi chú.

Thử bằng Chromium ngày 26.12.2026: `parent.document`, `document.cookie`, `fetch`, ảnh ngoài, đổi `location` của khung và của app đều bị chặn; Tailwind CDN chạy.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Công cụ `create_artifact` | Model "Chỉ chat" không dùng được; thêm bảng và API |
| Chạy trên một tên miền riêng | An toàn hơn nữa, nhưng chưa chốt nơi triển khai |
| Cho hiện ảnh từ web | Địa chỉ ảnh có thể mang nội dung trang ra ngoài |

## 4. Hệ quả

**Được:** mọi model dùng được, câu trả lời cũ cũng xem được, không có dữ liệu mới phải dọn.

**Mất / phải chấp nhận:**
- WebRTC bị chặn bằng chỉ thị `webrtc 'block'`. Trình duyệt chưa hỗ trợ chỉ thị này thì chỉ có lớp gỡ hàm tạo, và một khung lồng bên trong trang vượt qua được. Phần lộ ra cũng chỉ là thứ đã nằm trong trang.
- Không chính sách nào chặn `<link rel="preconnect">`: trang vẫn khiến trình duyệt tra được một tên miền. Trang chỉ biết nội dung của chính nó, nên phần lộ ra là thứ AI đã viết vào trang.
- Mỗi lần sửa AI viết lại cả trang. Trang rất dài có thể chạm giới hạn thời gian trả lời.
- AI đổi `<title>` thì thành artifact khác.
- Mỗi lượt chat thêm khoảng 300 token hướng dẫn.
- Với Groq trang tính vào ngân sách thường, nên trang dài dễ rơi khỏi ngữ cảnh.

**Điều kiện xem lại quyết định này:** cần trang gọi API, cần lưu hoặc chia sẻ trang.
