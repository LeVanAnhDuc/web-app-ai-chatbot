# Cloudflare Workers AI

Liên quan: FR-05 · FR-07 · FR-25 · NFR-REL-01 · ADR-0014 · ADR-0022

Thêm nhà cung cấp thứ tư theo khuôn có sẵn. Không có màn hình mới, không có migration.

- **Bật:** cần cả `CLOUDFLARE_ACCOUNT_ID` và `CLOUDFLARE_API_TOKEN`. Thiếu cả hai: model không hiện. Thiếu một: server không khởi động và nói rõ thiếu gì.
- **Model:** `gemma-4-26b`. Lý do chọn, model đã loại và tham số gửi kèm: ADR-0022.
- **Lỗi:** 429 (hết neuron hoặc quá tải) thành `PROVIDER_RATE_LIMITED`, còn lại `PROVIDER_UNAVAILABLE`.
- **Giao diện:** tên "Cloudflare", màu riêng `--provider-cloudflare` (MASTER.md), thêm vào dải nhà cung cấp ở trang đăng nhập.
- **Quản trị:** thẻ hạn mức tự đếm theo ngày UTC, admin nhập trần được.

## Việc

- [x] Env, danh mục model, provider, thẻ hạn mức, giao diện, test
- [x] Thử thật (26.12.2026): tiếng Việt, gọi công cụ, bước kết luận, số token báo về. Gemma đạt; GLM 4.7 Flash không đạt nên đã bỏ
