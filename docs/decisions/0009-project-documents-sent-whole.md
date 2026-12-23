# ADR-0009 · Gửi toàn bộ tài liệu project trong system prompt, trần 20 000 ký tự, không RAG

> **Ngày:** 2026-12-23
> **Trạng thái:** accepted
> **Liên quan:** FR-18 · FR-19 · FR-04 · NFR-DATA-01

## 1. Bối cảnh

AI phải trả lời dựa trên tài liệu của project. Tài liệu là chữ thuần do người dùng dán vào hoặc
đọc từ file .txt/.md, mỗi project thường chỉ vài trang. App dùng key miễn phí và chỉ có một
PostgreSQL, chưa có embedding hay vector store.

## 2. Quyết định

Mỗi lượt chat trong project gửi **toàn bộ** tài liệu trong system prompt, mỗi tài liệu có tên và
ranh giới rõ, ghi rõ đó là tài liệu tham khảo. Tổng nội dung mỗi project tối đa 20 000 ký tự, 20
tài liệu; vượt thì từ chối, không tự cắt. Trần được kiểm trong transaction có khoá dòng project.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| RAG: cắt đoạn, embedding, lấy đoạn gần nghĩa | Thêm embedding, vector store và lỗi "không tìm ra đoạn đúng", cho lượng chữ vẫn vừa ngữ cảnh |
| Gửi file cho nhà cung cấp (file API) | Mỗi nhà cung cấp một kiểu, có nơi không có; đổi model giữa chừng là mất tài liệu |
| Nhận tài liệu dài rồi cắt bớt khi gửi | AI trả lời thiếu mà người dùng không biết phần nào bị bỏ |

## 4. Hệ quả

**Được:**
- AI luôn thấy đủ tài liệu, với mọi model. Thêm hay xoá tài liệu có tác dụng ngay ở lượt sau.
- Không có hạ tầng mới, không có bước xử lý nền.

**Mất / phải chấp nhận:**
- Mọi lượt đều tốn token cho cả bộ tài liệu, kể cả câu hỏi không liên quan.
- System prompt nằm ngoài ngân sách 24 000 ký tự lịch sử: xấu nhất khoảng 52 000 ký tự một lượt.
- Tài liệu dài hơn trần phải tự rút gọn. PDF và Word chưa nhận.

**Điều kiện xem lại quyết định này:** có nhu cầu thật cho tài liệu dài hơn trần, hoặc hạn mức token/phút của key bị tài liệu dùng hết.
