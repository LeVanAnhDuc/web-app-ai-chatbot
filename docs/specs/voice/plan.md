# Nói thay vì gõ, và đọc to câu trả lời – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** Whisper bịa chữ khi im lặng · micro còn bật sau khi rời trang · hai câu trả lời đọc chồng nhau · Safari chặn âm thanh phát sau khi chờ mạng · lỗi của nhà cung cấp lộ ra ngoài.

- [x] **1. Server** — `VoiceModule`, nhận dạng loại file theo nội dung, model dự phòng, giới hạn theo giờ; e2e.
- [x] **2. Nói** — `useRecorder`, `RecorderBar`, chèn chữ vào chỗ con trỏ.
- [x] **3. Đọc to** — `speechText` (Markdown thành câu), `readAloud`, nút dưới câu trả lời.
- [x] **4. Thử thật** — một câu tiếng Việt qua micro giả của trình duyệt tới Groq; đọc bằng giọng máy và Gemini; 375, 768, 1024, 1440; build. Tài liệu.
