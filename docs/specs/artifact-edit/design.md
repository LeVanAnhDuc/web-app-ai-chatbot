# Artifact: xem theo thiết bị và sửa code

Liên quan: FR-42 · FR-43 · FR-33 · US-09 · ADR-0030 · ADR-0024

## Mục tiêu

Xem trang AI viết như trên điện thoại, máy tính bảng, máy tính hay một cỡ tự chọn. Sửa code ngay trong khung; AI làm tiếp từ bản đã sửa.

**Không làm:** tô màu code khi đang gõ, sửa bằng cách bấm vào trang, so sánh hai bản, xoá một bản, hai người cùng sửa.

## Cỡ màn hình

- Thanh dưới tab "Xem trước": Vừa khung (mặc định), Điện thoại 375 × 812, Máy tính bảng 768 × 1024, Máy tính 1440 × 900, Tự chỉnh.
- Trang nhận đúng chiều rộng đã chọn nên media query chạy như máy thật. Khung hẹp hơn thì cả trang thu nhỏ và ghi "thu còn 38%". Không phóng to.
- Tự chỉnh: gõ rộng và cao từ 240 đến 3840, kéo cạnh phải, hoặc phím mũi tên khi đang chọn cạnh đó.
- Đổi cỡ không tải lại trang: trò chơi đang chơi vẫn tiếp tục.

## Sửa code

- Tab "Code" có "Sửa code". Tab xem trước hiện ngay bản đang sửa. "Lưu thành bản mới" thêm một bản "bạn sửa"; bản cũ giữ nguyên.
- Trong lúc AI đang trả lời thì sửa được nhưng chưa lưu được.
- Bản chưa lưu còn nguyên khi đóng khung, mở bản khác hay sang cuộc chat khác; thẻ ghi "Chưa lưu". Đóng hoặc tải lại tab thì trình duyệt hỏi; đăng xuất thì mất.
- Thẻ trong câu trả lời mở bản mới nhất làm ra từ câu trả lời đó.
- Đổi `<title>` khi sửa vẫn là trang đó, kể cả khi AI viết tiếp với tên mới.

## Dữ liệu

Bảng `PageEdit` (ADR-0030). `GET` và `POST /conversations/:id/page-edits`. Tối đa 200.000 ký tự một bản, 100 bản một cuộc chat. Bản sửa mất cùng câu trả lời nó dựa vào: khi sửa lại câu hỏi, tạo lại câu trả lời hoặc xoá cuộc chat.

Khi gửi cho model, bản sửa mới nhất đứng vào chỗ trang mới nhất trong câu trả lời, kèm một câu nói rằng người dùng đã sửa. Câu trả lời đã lưu không đổi.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Mặc định khi mở | Vừa khung, như trước | Mở sẵn cỡ điện thoại |
| Rời trang khi chưa lưu | Giữ bản đang sửa, không hỏi | Hỏi như ở Cài đặt: làm Next.js dựng lại màn chat và đóng khung |
| Ô sửa code | Ô chữ đơn sắc | Trình soạn thảo có màu: thêm thư viện nặng |
| Tạo lại câu trả lời | Bản sửa dựa trên câu đó mất theo | Giữ lại, nhưng không còn chỗ nào để mở |
| Giới hạn | 100 bản, 200.000 ký tự | Không giới hạn |
