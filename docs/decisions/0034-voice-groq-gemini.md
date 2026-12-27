# ADR-0034: Giọng nói qua Groq Whisper, giọng đọc của máy rồi tới Gemini

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-52 · FR-53 · ADR-0023 · NFR-SEC-02

## Bối cảnh

Cần nhận tiếng Việt và tiếng Anh, đọc được cả hai, miễn phí, bằng key app đã có.

## Quyết định

Nói thành chữ dùng Groq Whisper. Đọc to dùng `speechSynthesis` của trình duyệt khi máy có giọng đúng ngôn ngữ, vì không tốn lượt và phát ngay; nếu không có thì dùng Gemini TTS, một đoạn mỗi lần.

Cả hai đi qua server của app để key không ra trình duyệt. Bản ghi âm và âm thanh không được lưu.

## Các phương án đã cân nhắc

- **`SpeechRecognition` của trình duyệt:** không có trên Firefox, và Chrome gửi tiếng nói tới Google ngoài tầm kiểm soát của app.
- **Groq TTS:** chỉ có tiếng Anh và tiếng Ả Rập. **Cloudflare TTS:** chỉ tiếng Anh và Tây Ban Nha.
- **Chỉ dùng giọng máy:** nhiều máy Windows không có giọng tiếng Việt.

## Hệ quả

- Tiếng nói được gửi tới Groq; câu trả lời được gửi tới Google khi đọc bằng Gemini.
- Whisper bịa câu khi không có tiếng nói ("Thank you.", "Hãy subscribe cho kênh…") và tự chấm là chắc chắn. Vì vậy phải đo âm lượng trước khi gửi.
- Lần đọc đầu bằng Gemini chờ khoảng 2 đến 4 giây. Hạn mức miễn phí mỗi ngày của Gemini TTS chưa rõ; hết lượt thì app báo.
