# Layout Quản trị và Cài đặt – kế hoạch

> Chạy inline (superpowers:executing-plans). Spec: [design.md](design.md)

**Dễ sai:** đổi mục làm mất số đang gõ · 404 của `/admin` · bộ nhớ đệm bị xoá khi đổi layout · ngày UTC.

- [x] **1. API** — `GET /admin/stats`, `UsageService.stats`, index `UsageDaily(day)`; e2e.
- [x] **2. Hai khung** — `SignedIn`, `ConsoleShell`, nhóm route `(chat)`; test đổi mục, về trang chat.
- [x] **3. Tổng quan** — ô số, `BarList`, `DayBars`, dùng lại `UsageChart`.
- [x] **4. Màn hình cũ** — bỏ tab, nới rộng, hai cột từ 1100px.
- [x] **5. Thử thật** — 375, 768, 1024, 1440. Tài liệu.
