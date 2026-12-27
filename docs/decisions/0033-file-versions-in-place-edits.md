# ADR-0033: Sửa file Word, Excel tại chỗ và giữ mọi phiên bản

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-49 · FR-50 · FR-51 · ADR-0032 · ADR-0031

## Bối cảnh

AI và người dùng cùng sửa một file. App chỉ hiểu một phần của Word và Excel, nhưng không được làm hỏng phần nó không hiểu. Không ai được mất việc đã làm.

## Quyết định

Phần ghi sửa thẳng vào XML của file gốc: chỉ đoạn văn hoặc ô đã đổi được viết lại, phần khác giữ nguyên. Thứ không thể giữ trong đoạn bị viết lại (theo dõi thay đổi, ghi chú, trường tự động) được trả về thành danh sách `losses`, để hỏi người dùng trước khi lưu và để AI nói ra.

Mỗi lần lưu là một dòng `Attachment` mới, trỏ về bản đầu bằng `rootId`. Bên lưu phải nêu bản đã dựa vào; server từ chối khi đó không còn là bản mới nhất.

AI sửa không cần duyệt, khác với ứng dụng ngoài (ADR-0019): thay đổi ở trong app và quay lại được.

## Các phương án đã cân nhắc

- **Đổi sang HTML rồi tạo lại file:** đơn giản hơn nhiều nhưng mất biểu đồ, kiểu, đầu trang.
- **OnlyOffice, Collabora:** sửa được gần như mọi thứ, nhưng phải chạy thêm một server nặng.
- **Ghi đè file cũ:** tốn ít chỗ hơn nhưng AI sửa sai là mất bản gốc.
- **Tiptap:** thêm một lớp trên ProseMirror mà phần này không cần.

## Hệ quả

- Mỗi bản chiếm chỗ bằng cả file, tính vào 200 MB của tài khoản.
- Công thức được tính bằng bộ tính riêng, đủ cho hàm thường gặp. Hàm lạ hiện "…" và Excel tính lại khi mở.
- AI viết Markdown nên số tự động của Word phải được ghép lại: nhãn AI chép thì bỏ, danh sách cũ thì giữ (bất biến 42). Số gõ tay vẫn là chữ.
- Bảng what-if và sổ đếm ngày từ 1904: không tính hàm ngày trong app, Excel tính khi mở.
- Biểu đồ, hình, macro không sửa được trong app, nhưng còn trong file.
