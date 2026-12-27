# Nói thay vì gõ, và đọc to câu trả lời

Liên quan: FR-52 · FR-53 · US-02 · ADR-0034 · NFR-SEC-02 · NFR-A11Y-03

## Mục tiêu

Nói một câu thành chữ trong ô nhập để xem lại rồi mới gửi, và nghe câu trả lời khi không muốn đọc. Ưu tiên tiếng Việt và tiếng Anh.

**Không làm ở phần này:** nói chuyện hai chiều liên tục, tự đọc câu trả lời, lưu bản ghi âm, chọn giọng.

## Hành vi

**Nói**

- Nút micro cạnh nút gửi. Bấm thì ô nhập thành thanh "Đang nghe", có thời gian và chấm đỏ to nhỏ theo tiếng nói.
- "Xong" chuyển thành chữ, đặt đúng chỗ con trỏ, không tự gửi. "Huỷ" hoặc Escape bỏ bản ghi.
- Tối đa 3 phút, hết giờ thì tự chuyển thành chữ.
- Im lặng thì không gửi gì lên và báo "Không nghe thấy tiếng nói nào".
- Micro bị chặn, không có micro, hết lượt: mỗi trường hợp một câu riêng.

**Đọc to**

- Nút loa dưới mỗi câu trả lời, bấm lần nữa để dừng. Mỗi lúc chỉ đọc một câu trả lời.
- Bỏ qua khối code, ảnh, số nguồn, bảng dài hơn 5 dòng. Địa chỉ web chỉ đọc tên trang.
- Dùng giọng của máy khi có giọng đúng ngôn ngữ, không thì dùng Gemini.
- Rời cuộc chat hoặc bắt đầu nói thì dừng đọc.

## Cách làm

- `POST /api/voice/transcriptions`: nhận file ghi âm, gửi Groq Whisper `large-v3-turbo`, hết lượt thì `large-v3`.
- `POST /api/voice/speech`: nhận tối đa 500 ký tự, trả WAV từ `gemini-3.8-flash-lite-tts`, dự phòng `gemini-3.8-flash-tts`. Trình duyệt tải sẵn đoạn sau trong lúc phát đoạn trước.
- `GET /api/models` trả thêm `voice` để biết có nút micro hay không.
- Không lưu bản ghi âm, không lưu âm thanh, không ghi log nội dung.

## Tự quyết

| Việc | Đã chọn | Phương án khác |
| --- | --- | --- |
| Ngôn ngữ khi nói | Để Whisper tự nhận; ra thứ tiếng thứ ba thì nghe lại theo ngôn ngữ giao diện | Luôn ép theo giao diện: nói tiếng Anh trên giao diện tiếng Việt sẽ sai |
| Nhận biết im lặng | Đo âm lượng ở trình duyệt, cộng danh sách **nguyên câu** Whisper hay bịa ở server. Thà để lọt một câu bịa còn hơn mất câu người dùng nói thật | Tin điểm tin cậy của Whisper: thử thật thì luôn báo là có tiếng nói |
| Ngôn ngữ khi đọc | Đoán theo dấu tiếng Việt, một ngôn ngữ cho cả câu trả lời | Đổi giọng theo từng câu |
| Giới hạn | 60 lần nói và 120 đoạn đọc mỗi giờ cho một tài khoản | Không giới hạn: một người dùng hết lượt miễn phí của mọi người |
| Token | Không tính vào hạn mức token hằng ngày | Tính như một câu trả lời |
| Ô nhập trên điện thoại | Chữ dài thì chiếm trọn một hàng, nút nằm dưới | Bốn nút hai bên, chỗ gõ còn khoảng 95px |
