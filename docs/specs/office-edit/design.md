# Word, Excel: AI và người dùng cùng sửa

Liên quan: FR-49 · FR-50 · FR-51 · FR-48 · US-11 · ADR-0033 · ADR-0032 · ADR-0020 · ADR-0027

## Mục tiêu

Nhờ AI sửa hoặc tạo file `.docx`, `.xlsx` ngay trong cuộc chat, tự tay sửa tiếp trong app, và luôn quay lại được bản trước.

**Không làm ở phần này:** sửa biểu đồ, macro, hình, định dạng phức tạp; đổi tên trang tính; nhiều người sửa cùng lúc.

## Hành vi

**AI**

- Đọc, sửa, tạo file Word và Excel bằng năm công cụ có sẵn trong app: "Đọc file", "Sửa file Word", "Sửa file Excel", "Tạo file Word", "Tạo file Excel".
- Mỗi lần sửa thành một bản mới. Dưới bước đó có thẻ file; bấm để mở đúng bản ấy.
- Có thứ không giữ được thì thẻ ghi rõ là gì.
- Bốn model "Chỉ chat" và chế độ so sánh chỉ đọc, không sửa.

**Người dùng**

- Trong khung xem, nút "Sửa" mở trình sửa cho bản mới nhất.
  - Word: chữ, tiêu đề, đậm, nghiêng, danh sách nhiều cấp, bảng (thêm, xoá hàng và cột).
  - Excel: ô và công thức, thêm hoặc xoá hàng, cột, thêm trang tính, kết quả công thức tính lại ngay.
- "Lưu" tạo bản mới. Nếu bản mới sẽ thiếu gì thì hỏi trước khi lưu.
- Chọn bản cũ để xem, tải về, hoặc "Dùng lại bản này" (thành bản mới nhất, không xoá bản nào).
- Đóng khi chưa lưu thì hỏi lại.
- File đã có bản mới hơn trong lúc đang sửa: không ghi đè, cho tải bản đang sửa về máy.

## Cách làm

- Phần ghi nằm cạnh phần đọc ở `@ai-chatbot/shared/office`. Nó chỉ thay những đoạn, những ô đã đổi trong file gốc; phần còn lại giữ nguyên từng byte.
- Mỗi bản là một dòng `Attachment` có `rootId`, `version`, `author`. Lưu bằng `POST /attachments/:id/versions`, `id` là bản đã dựa vào; không phải bản mới nhất thì 409 `FILE_CHANGED`.
- Server sửa file trong tiến trình con như lúc đọc. Trình duyệt tự ghi file rồi gửi lên; server đọc lại từ đầu như một file tải lên.
- Trình sửa Word dùng ProseMirror, chỉ tải khi bấm "Sửa".
- Chữ AI đọc ở các câu hỏi sau luôn là của bản mới nhất.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| AI sửa file có phải xin phép không | Không: bản cũ còn nguyên, quay lại được | Hỏi trước mỗi lần như ứng dụng ngoài |
| Khi nào AI có công cụ này | Cuộc chat có file Word, Excel, hoặc ba câu hỏi gần nhất nhắc tới Word, Excel, bảng tính | Luôn có: mọi câu hỏi tốn thêm token |
| Sửa Word | AI phải đọc file ngay trước khi sửa | Sửa theo trí nhớ, dễ nhầm đoạn |
| Hai người cùng lưu | Bản sau bị từ chối, không mất bản nào | Bản sau đè bản trước |
| File AI tạo | Thuộc về cuộc chat, có trong "File của tôi", còn lại cả khi sửa câu hỏi cũ | Xoá theo câu trả lời |
| Câu trả lời đã ghi file | Không "Tạo lại" được, như ứng dụng ngoài | Tạo lại và sinh thêm bản |
| Công thức app chưa hỗ trợ | Hiện "…"; Excel tính khi mở file | Không cho lưu |
| Dung lượng | Mỗi bản tính vào 200 MB; xoá file là xoá mọi bản | Chỉ tính bản mới nhất |
| Hàng mới chèn | Lấy kiểu của hàng trên, để trống | Chép cả công thức |

## Lỗi có sẵn đã sửa cùng

Model OpenRouter mở kết nối rồi im quá giờ làm **cả server dừng**: thư viện `@openrouter/ai-sdk-provider` 3.1.0 bỏ sót một lỗi khi huỷ luồng. Lỗi này có từ trước đợt 4. Đã vá bằng `patches/` và có test chạy đúng mã của thư viện.
