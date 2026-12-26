# Nhiều model mỗi nhà cung cấp

Liên quan: FR-05 · FR-07 · FR-25 · FR-28 · ADR-0022 · ADR-0023

- **Danh mục:** 11 model của 5 nhà cung cấp, trong `models.config.ts`. Kết quả thử và lý do chọn: ADR-0023.
- **Nhãn "Chỉ chat":** trong danh sách chọn model. Rê chuột hoặc dùng phím mũi tên tới model đó thì hiện giải thích.
- **Có ứng dụng đang bật:** một dòng trên ô chat nói model này không dùng được chúng (màn hình cảm ứng không có rê chuột). Mục "Ứng dụng" trong menu "+" bị khoá và nói lý do; skill của ứng dụng không hiện, giống khi so sánh hai model.
- **Bật nhà cung cấp:** `GROQ_API_KEY`, `VAAYA_API_KEY`. Key Vaaya phải kết nối GitHub một lần.
