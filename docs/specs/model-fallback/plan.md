# Tự chuyển model – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Cách làm:** vòng thử nằm trong `AnswerService.send`; `ChatService` chọn trước tối đa 2 model thay (`pickStandIns`); trình duyệt nhận metadata mới khi đổi model.

**Dễ sai:** hết giờ của model đầu làm huỷ model sau · người dùng rời đi giữa hai lần thử · tạo lại câu trả lời làm mất câu cũ · đếm hai lượt · project nhớ nhầm model.

- [x] **1. Dữ liệu** — `AssistantMetadata.fallback`, `ChatRequestBody.fallback`, cột `fallbackFrom` và `fallbackCode`.
- [x] **2. Chọn model** — `stand-ins.ts`, `failed-models.ts`, `UsageService.usedUp`; unit test.
- [x] **3. Vòng thử** — `AnswerService.send`; e2e `chat-fallback.e2e-spec.ts`.
- [x] **4. Client** — công tắc trong `ModelPicker`, dòng thông báo trong `AssistantMessage`, `lastAnswerModel`.
- [x] **5. Thử thật** — key Gemini sai: model khác trả lời; 375 và 1440.
- [x] **6. Tài liệu** — FR-34, ADR-0025, README.
