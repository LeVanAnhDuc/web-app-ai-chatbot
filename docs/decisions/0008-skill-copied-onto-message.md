# ADR-0008 · Chép tên và nội dung skill vào tin nhắn dùng nó, không lưu tham chiếu

> **Ngày:** 2026-12-23
> **Trạng thái:** accepted
> **Liên quan:** FR-16 · FR-17 · FR-06 · NFR-REL-02 · NFR-DATA-01

## 1. Bối cảnh

Một skill chỉ có tác dụng cho đúng tin nhắn gọi nó. Nhưng câu trả lời của tin đó có thể được
làm lại sau: tạo lại, thử lại sau lỗi, gửi bằng model khác. Trong lúc ấy người dùng có thể đã
sửa hoặc xoá skill. Tin nhắn cũng phải hiện nhãn `/ten` sau khi tải lại trang.

## 2. Quyết định

Khi lưu tin nhắn, server chép `skillName` và `skillInstructions` vào hàng `Message`. Mọi lượt trả
lời đọc skill từ bản chép trên tin người dùng đang được trả lời. Client chỉ nhận `skillName`
(trong `metadata`); `skillInstructions` không bao giờ ra khỏi server.

## 3. Phương án đã loại

| Phương án | Vì sao loại |
| --- | --- |
| Chỉ lưu `skillId` | Sửa skill thì "tạo lại" ra câu trả lời theo skill khác với lúc hỏi; xoá skill thì mất cả nhãn lẫn hướng dẫn, hoặc phải cấm xoá / xoá mềm |
| Lưu `skillId` + bảng phiên bản skill | Đúng nhưng thêm một bảng và luật dọn phiên bản, chỉ để phục vụ việc trả lời lại |
| Ghép hướng dẫn vào chữ của tin nhắn | Người dùng thấy chữ mình không gõ; hướng dẫn đi theo lịch sử sang mọi lượt sau |

## 4. Hệ quả

**Được:**
- Trả lời lại luôn cùng một hướng dẫn. Xoá skill là xoá thật, không cần giữ lại cho tin cũ.
- Thử lại một tin đã lưu vẫn chạy khi skill không còn.
- Sửa tin cũng mang bản chép theo (`keepSkill` trong `POST /chat`), trừ khi người dùng bỏ nhãn skill trong khung sửa.

**Mất / phải chấp nhận:**
- Tối đa 4.000 ký tự lặp lại ở mỗi tin dùng skill.
- Xoá skill không xoá các bản chép; chúng mất khi xoá cuộc chat hoặc tài khoản (bảng PII, `nfr.md`).
- Sửa skill không sửa được câu trả lời cũ bằng "tạo lại"; phải gửi tin mới.

**Điều kiện xem lại quyết định này:** một tin dùng được nhiều skill, hoặc skill dài hơn nhiều lần 4.000 ký tự.
