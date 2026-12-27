# ADR-0030: Bản trang người dùng sửa nằm trong bảng riêng, không sửa câu trả lời

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-43 · FR-33 · ADR-0024

## Bối cảnh

Trang AI viết nằm trong chữ của câu trả lời, không có bảng (ADR-0024). Người dùng cần sửa code và AI phải làm tiếp từ bản đó.

## Quyết định

Bảng `PageEdit`: cả code, câu trả lời làm gốc (`messageId`, khoá ngoại, xoá theo), trang nào (`key`) và tin cuối cùng lúc lưu (`after`, chỉ để xếp thứ tự). `groupPages` ở `shared` trộn chúng với các bản trong câu trả lời cho cả hai phía.

Khi dựng ngữ cảnh, `withPageEdits` thay trang mới nhất bằng bản sửa mới nhất. Không ghi gì vào `Message`.

## Các phương án đã cân nhắc

- **Sửa thẳng câu trả lời:** mất bản cũ, và `answerVersion` (ADR-0020) đổi nên các tab khác báo cuộc chat đã thay đổi.
- **Thêm một tin nhắn của người dùng chứa code:** tốn một lượt hỏi, làm dài cuộc chat và ngữ cảnh.
- **Chuyển mọi artifact sang bảng:** phải chuyển dữ liệu cũ, trong khi chữ của câu trả lời vẫn là nguồn khi AI đang viết.

## Hệ quả

- Tạo lại câu trả lời thì bản sửa dựa trên nó mất.
- Cuộc chat dài chưa tải phần cũ thì bản sửa của phần đó chưa hiện, dù AI đã nhận được.
- Mọi nơi mới đọc trang của một cuộc chat phải đưa cả bản sửa vào `groupPages`.
