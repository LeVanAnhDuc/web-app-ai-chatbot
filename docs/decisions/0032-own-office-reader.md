# ADR-0032: Tự đọc file Word và Excel, dùng chung cho server và trình duyệt

- **Ngày:** 2026-12-27
- **Trạng thái:** accepted
- **Liên quan:** FR-47 · FR-48 · ADR-0031

## Bối cảnh

AI cần chữ của file, người dùng cần xem file, và phần 7 cần sửa file mà không làm mất thứ app không hiểu. `.docx` và `.xlsx` là file zip chứa XML.

## Quyết định

Phần đọc nằm ở `@ai-chatbot/shared/office`, trên `fflate` (zip), `@xmldom/xmldom` (XML) và `ssf` (cách hiện số của Excel). Nó là lối vào riêng, nên nơi chỉ cần kiểu dữ liệu không phải tải nó. Trang tính được quét bằng mẫu chữ, không dựng cây XML, vì có thể có hàng triệu ô.

Bản xem của Word dùng `docx-preview`, vẽ trong khung `srcdoc` có `sandbox` không kèm `allow-scripts` và CSP riêng `default-src 'none'`.

## Các phương án đã cân nhắc

- **`exceljs`:** đọc rồi ghi lại sẽ bỏ biểu đồ; bản phát hành gần nhất là năm 2024.
- **`xlsx` trên npm:** bản đăng ở npm đã cũ, bản mới phải tải từ nơi khác.
- **`mammoth`:** chỉ đọc một chiều sang HTML, không giúp gì cho việc sửa.
- **LibreOffice trên server:** giống bản thật nhất nhưng thêm một phần mềm lớn phải cài và cô lập.

## Hệ quả

- Tối đa 5.000 phần và 100 MB sau khi bung. Server còn chặn thêm bằng thời gian và bộ nhớ của tiến trình con.
- Trình duyệt đọc file ngay trong trang, không có giới hạn thời gian: file nặng làm trang chậm một lúc.
- Bản xem Word chỉ gần đúng: ngắt trang, phông không có trên máy và hình vẽ phức tạp có thể khác.
- Ô có công thức hiện kết quả Excel đã lưu; app không tự tính.
