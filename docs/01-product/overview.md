# Tổng quan sản phẩm

> **Trả lời:** Sản phẩm này là gì, cho ai, và **KHÔNG** làm gì?
> **Trạng thái:** 🟡 một phần — §6 chưa có chỉ số, trần chi phí hạ tầng chưa chốt
> **Cập nhật:** 2026-12-24 · commit —
> **Cập nhật khi:** định vị đổi · thêm/bớt một Non-Goal · trần chi phí đổi

<!-- CÁCH ĐIỀN
File này là nơi DUY NHẤT trả lời "cái này có thuộc phạm vi không". Mọi tranh luận
về scope kết thúc ở đây.

Mục 4 (Non-Goals) là mục quan trọng nhất và là mục dễ bỏ trống nhất. Một Non-Goal
tốt là thứ nghe HỢP LÝ mà vẫn bị từ chối — "không làm chat realtime", "không hỗ trợ
nhiều tổ chức". Nếu danh sách Non-Goals trống, file này chưa làm được việc của nó.

KHÔNG chứa: danh sách tính năng (-> 02-requirements/scope.md), ngưỡng kỹ thuật
(-> 02-requirements/nfr.md), thuật ngữ (-> 01-product/glossary.md).
-->

## 1. Một câu định vị

Một AI chatbot kiểu ChatGPT/Gemini cho người có tài khoản: chat với nhiều nhà cung cấp AI
(Gemini, Groq, OpenRouter, Cloudflare, Vaaya) trong cùng một ô chat, đổi model giữa chừng được, và mọi cuộc
chat được lưu lại theo tài khoản.

## 2. Vấn đề đang giải

Mỗi nhà cung cấp AI có giao diện riêng, lịch sử riêng; muốn thử câu trả lời của model khác
phải mở app khác và chép lại ngữ cảnh. Ở đây ngữ cảnh ở yên một chỗ, chỉ đổi model.

## 3. Người dùng mục tiêu

Người đã đăng ký tài khoản, dùng trình duyệt trên điện thoại hoặc máy tính để hỏi đáp, viết,
học, lập trình. Bản đầu chỉ dùng API key miễn phí của bên mình.

## 4. Non-Goals — dứt khoát không làm

- ~~Không giới hạn số tin nhắn theo từng người dùng~~ (bỏ 2026-12-24, ADR-0012): app có trần token
  mỗi ngày theo model, do admin đặt.
- **Không chat giữa người với người, không realtime nhiều người.** Đây là chat với AI.
- **Không dùng logo hay màu thương hiệu của nhà cung cấp.** Tránh bị hiểu là sản phẩm chính thức của họ (ADR-0001).
- **Không cho dùng app khi chưa đăng nhập.** Lịch sử gắn với tài khoản; không có chế độ khách.
  Link chia sẻ chỉ để xem nội dung chủ đã chọn, không chat được (ADR-0035).

**Để sau — không phải Non-Goal** (sẽ làm, chưa làm ở bản đầu): người dùng gắn API key riêng ·
key trả phí của bên mình · quên mật khẩu / xác minh email · đăng nhập qua Ducker ID. (Tìm kiếm lịch sử và sửa tin nhắn đã vào đợt 2: FR-12, FR-14; gửi ảnh/file đã vào đợt 3: FR-36, FR-37; chia sẻ bằng link đã vào đợt 4: FR-54, FR-55.)

## 5. Mô hình

| Câu hỏi | Trả lời |
| --- | --- |
| Ai trả tiền | Không ai ở bản đầu — dùng API key miễn phí của bên mình |
| Trả bằng gì | — |
| **Trần chi phí hạ tầng / tháng** | Chi phí gọi AI: 0 (chỉ key miễn phí). Hosting: <!-- TODO: chưa chốt nơi triển khai --> |

## 6. Thế nào là thành công

<!-- TODO: 2-3 chỉ số đo được. Không phải "người dùng thích", mà "X người dùng lại sau 7 ngày". -->

1. <!-- TODO -->
