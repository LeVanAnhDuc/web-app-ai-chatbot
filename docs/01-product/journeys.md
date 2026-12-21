# Luồng người dùng

> **Trả lời:** Người dùng đi qua những luồng nào từ đầu đến cuối?
> **Trạng thái:** 🟢 đủ cho bản đầu
> **Cập nhật:** 2026-12-21 · commit —
> **Cập nhật khi:** có luồng người dùng mới · một luồng cũ đổi bản chất

<!-- CÁCH ĐIỀN
Viết bằng NGÔN NGỮ NGƯỜI DÙNG. Không có tên bảng, tên endpoint, tên component ở đây.
Mỗi luồng một mục, ID tăng dần US-01, US-02... không tái dùng số.

Mục "Điều gì có thể sai" là mục có giá trị nhất — nó là nguồn của test case và của
các trạng thái lỗi trên UI. Bỏ trống mục đó thì AI sẽ chỉ hiện thực đường đi đẹp.

KHÔNG chứa: chi tiết bố cục UI, danh mục chức năng (-> 02-requirements/scope.md).
-->

## US-01 · Tạo tài khoản và vào app

**Bối cảnh:** Người mới mở app lần đầu trên điện thoại hoặc máy tính, chưa có tài khoản.

**Các bước:**
1. Mở app → được đưa tới trang đăng nhập.
2. Chọn "Tạo tài khoản", nhập email, mật khẩu, nhập lại mật khẩu.
3. Tạo xong thì vào thẳng app, đã đăng nhập, thấy cuộc chat mới.
4. Lần sau mở app trên cùng trình duyệt thì vào thẳng, không phải đăng nhập lại.
5. Đăng xuất từ thanh bên → quay về trang đăng nhập.

**Kết quả mong đợi:** Có tài khoản, đang đăng nhập; đăng nhập còn hiệu lực khi mở lại trình duyệt cho đến khi đăng xuất hoặc lâu không dùng.

**Điều gì có thể sai:**
- Email đã có tài khoản → báo rõ, gợi ý đăng nhập.
- Mật khẩu không đủ điều kiện, hai mật khẩu không khớp → báo ngay dưới ô.
- Đăng nhập sai → báo chung "email hoặc mật khẩu không đúng", không nói sai cái nào.
- Thử đăng nhập quá nhiều lần → bị chặn tạm, báo thử lại sau.
- Mất mạng hoặc server lỗi khi bấm nút → báo lỗi, nút bấm lại được, không treo.
- Phiên hết hạn khi đang dùng → đưa về trang đăng nhập, đăng nhập xong quay lại chỗ cũ.
- Vào thẳng một đường dẫn trong app khi chưa đăng nhập → về trang đăng nhập.

**Chức năng liên quan:** FR-01 · FR-02 · FR-03

---

## US-02 · Hỏi AI và đổi model giữa chừng

**Bối cảnh:** Người dùng đã đăng nhập, mở một cuộc chat mới.

**Các bước:**
1. Thấy lời chào và vài gợi ý; bấm một gợi ý hoặc tự gõ câu hỏi rồi gửi.
2. Câu trả lời chạy dần ra; có thể bấm dừng giữa chừng.
3. Chọn một model khác ở ô chọn model, hỏi tiếp — câu trả lời mới ghi tên model đã viết nó.
4. Không ưng một câu trả lời → bấm tạo lại.

**Kết quả mong đợi:** Thấy câu trả lời ngay khi model bắt đầu viết; mỗi câu trả lời ghi rõ model nào viết; cuộc chat được lưu.

**Điều gì có thể sai:**
- Nhà cung cấp hết hạn mức miễn phí → báo rõ, cho thử lại hoặc gửi bằng model khác.
- Nhà cung cấp không trả lời / quá thời gian → báo lỗi, không quay vòng chờ mãi.
- Mất mạng giữa lúc đang trả lời → giữ phần đã nhận, báo lỗi, cho thử lại.
- Bấm gửi hai lần → chỉ gửi một tin.
- Bấm dừng → phần đã nhận được giữ và lưu.

**Chức năng liên quan:** FR-04 · FR-05 · FR-06 · FR-07 · FR-11

---

## US-03 · Quay lại một cuộc chat cũ

**Bối cảnh:** Người dùng đã chat vài lần trước đó, giờ mở app trên máy khác.

**Các bước:**
1. Đăng nhập → thanh bên liệt kê các cuộc chat, mới nhất trên cùng, nhóm theo ngày.
2. Bấm một cuộc chat → thấy lại toàn bộ tin nhắn và model đã trả lời từng câu.
3. Hỏi tiếp trong cuộc chat đó; AI nhớ ngữ cảnh cũ.
4. Đổi tên hoặc xoá cuộc chat từ menu ⋯.

**Kết quả mong đợi:** Lịch sử giống hệt trên mọi máy; chỉ người sở hữu thấy được cuộc chat của mình.

**Điều gì có thể sai:**
- Mở đường dẫn tới cuộc chat của người khác → không thấy gì, như không tồn tại.
- Xoá nhầm → luôn hỏi xác nhận trước khi xoá.
- Danh sách rất dài → tải dần, không tải hết một lúc.
- Cuộc chat đã xoá ở máy khác → mở ra thì báo không còn.

**Chức năng liên quan:** FR-08 · FR-09 · FR-10
