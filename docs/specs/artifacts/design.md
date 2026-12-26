# Artifact: xem trang HTML chạy thật

Liên quan: FR-33 · US-09 · ADR-0024 · NFR-A11Y-02 · NFR-A11Y-03

## Mục tiêu

Khi AI viết một trang HTML hoặc hình SVG, người dùng thấy giao diện chạy thật thay vì chỉ thấy code, và nhờ AI sửa tiếp được.

**Không làm:** sửa code bằng tay trong khung, chia sẻ bằng link, chạy React/Python, lưu artifact thành danh sách riêng.

## Hành vi

- Khối ` ```html ` là một trang hoàn chỉnh (có `<!doctype html>` hoặc `<html`) và khối ` ```svg ` hiện thành **thẻ** trong câu trả lời: tên, loại, phiên bản. Bấm thẻ thì mở khung xem.
- Khối HTML nhỏ (một đoạn, không phải cả trang) vẫn là khối code như cũ.
- Khung xem có hai thẻ **Xem trước** và **Code**, nút sao chép, tải file, đóng; và chọn phiên bản khi có từ hai bản.
- Từ 1024px: khung nằm bên phải ô chat, chia đôi. Hẹp hơn: mở toàn màn hình, Esc hoặc nút đóng để quay lại chat.
- Từ 1024px, khung tự mở khi AI bắt đầu viết một trang mới; lúc đang viết thì hiện Code, viết xong thì chuyển sang Xem trước. Người dùng đã đóng thì câu trả lời đó không tự mở lại. Điện thoại không tự mở.
- **Phiên bản:** các trang cùng `<title>` trong một cuộc chat là các bản của cùng một artifact, đánh số theo thứ tự. Khác title là artifact khác.
- Câu trả lời bị dừng giữa chừng: thẻ ghi "Chưa viết xong", vẫn xem được phần đã có.

## Cách làm

- Client nhận diện trong markdown (`libs/artifacts.ts`), không thêm bảng và không thêm API. Nội dung vẫn là chữ của câu trả lời.
- System prompt thêm một đoạn ngắn ở mọi lượt: khi được nhờ làm trang hay giao diện thì viết một trang đầy đủ trong một khối, giữ nguyên `<title>` khi sửa, thư viện chỉ từ các CDN được phép, không dùng ảnh từ web.
- **Ngữ cảnh:** trang mới nhất được gửi nguyên vẹn cho model khi tin chứa nó còn trong ngữ cảnh, tính vào một phần dành riêng `referenceChars` (40 000 ký tự; Groq: 0), ngoài ngân sách lịch sử thường. Các bản cũ hơn thay bằng một dòng ghi chú.

## An toàn

- `iframe` với `srcdoc` và `sandbox="allow-scripts allow-forms"`, không có `allow-same-origin`: trang không đọc được cookie, bộ nhớ hay nội dung app.
- CSP đặt ở đầu trang: script, style và font chỉ inline hoặc từ `cdn.tailwindcss.com`, `cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `unpkg.com`, Google Fonts; `connect-src 'none'`, `form-action 'none'`; ảnh chỉ `data:` và `blob:`.
- App gửi header `frame-src 'none'` để khung không bị chuyển sang một website khác.

## Kiểm

Unit: nhận diện, đang viết dở, đánh số bản, ngữ cảnh. Trình duyệt thật: script chạy; đọc `parent.document` lỗi, `localStorage` là bộ nhớ tạm; `fetch` lỗi; chuyển trang bị chặn; 375, 768, 1440.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Cách tạo artifact | Nhận diện khối code: cả 11 model dùng được | Công cụ tạo artifact: 4 model "Chỉ chat" không dùng được |
| Ảnh từ web ngoài | Chặn, vì địa chỉ ảnh có thể mang dữ liệu ra ngoài | Cho hiện: đẹp hơn, kém an toàn hơn |
| Đoạn hướng dẫn trong system prompt | Gửi ở mọi lượt (khoảng 300 token) | Chỉ khi đoán người dùng cần: dễ đoán sai |
