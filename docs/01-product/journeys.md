# Luồng người dùng

> **Trả lời:** Người dùng đi qua những luồng nào từ đầu đến cuối?
> **Trạng thái:** 🟢 đủ cho bản đầu
> **Cập nhật:** 2026-12-26 · commit —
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
1. Thấy lời chào và vài gợi ý; bấm một gợi ý hoặc tự gõ, hoặc bấm micro để nói rồi xem lại chữ, rồi gửi.
2. Câu trả lời chạy dần ra; có thể bấm dừng giữa chừng, hoặc bấm loa để nghe khi đã xong.
3. Chọn một model khác ở ô chọn model, hỏi tiếp — câu trả lời mới ghi tên model đã viết nó.
4. Cần chuyện mới → bật "Tìm web", câu trả lời có mục nguồn bên dưới.
5. Không ưng một câu trả lời → bấm tạo lại.

**Kết quả mong đợi:** Thấy câu trả lời ngay khi model bắt đầu viết; mỗi câu trả lời ghi rõ model nào viết; cuộc chat được lưu.

**Điều gì có thể sai:**
- Model hết hạn mức, quá tải hoặc quá chậm khi chưa viết gì → model khác trả lời thay và nói rõ; tắt được. Không model nào trả lời được → báo rõ, cho thử lại hoặc gửi bằng model khác.
- Nhà cung cấp không trả lời / quá thời gian → báo lỗi, không quay vòng chờ mãi.
- Mất mạng giữa lúc đang trả lời → giữ phần đã nhận, báo lỗi, cho thử lại.
- Bấm gửi hai lần → chỉ gửi một tin.
- Bấm dừng → phần đã nhận được giữ và lưu.

**Chức năng liên quan:** FR-04 · FR-05 · FR-06 · FR-07 · FR-11 · FR-14 · FR-15 · FR-16 · FR-17 · FR-34 · FR-35 · FR-36 · FR-37 · FR-52 · FR-53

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

**Chức năng liên quan:** FR-08 · FR-09 · FR-10 · FR-12 · FR-13

---

## US-04 · Làm việc theo project

**Bối cảnh:** Người dùng có vài việc dài hơi khác nhau, mỗi việc cần AI biết những thứ khác nhau.

**Các bước:**
1. Mở Project ở thanh bên, tạo một project.
2. Viết chỉ dẫn, thêm tài liệu, chọn model mặc định. Chỉ dẫn chung của tài khoản vẫn áp dụng; muốn AI chỉ theo chỉ dẫn của project thì tắt đi.
3. Hỏi ngay trong trang project; AI trả lời theo chỉ dẫn và tài liệu đó.
4. Quay lại project sau này, mở tiếp một cuộc chat cũ của nó. Cuộc chat trong project chỉ liệt kê ở trang project; tìm kiếm thì vẫn thấy.

**Kết quả mong đợi:** Chỉ dẫn, tài liệu và cuộc chat của project này không ảnh hưởng project khác hay cuộc chat bên ngoài.

**Điều gì có thể sai:**
- Tài liệu quá dài → báo còn bao nhiêu ký tự, không tự cắt.
- File không phải .txt/.md, hoặc không đọc đúng được chữ → nói rõ lý do, không lưu chữ hỏng.
- Project đã xoá ở nơi khác → mở ra thì báo không còn, cuộc chat trong đó cũng vậy.
- Xoá project → hỏi xác nhận, nói rõ số cuộc chat và tài liệu sẽ mất.

**Chức năng liên quan:** FR-18 · FR-19

---

## US-05 · So hai model rồi chat tiếp

**Bối cảnh:** Người dùng chưa biết model nào trả lời tốt hơn cho câu hỏi của mình.

**Các bước:**
1. Bấm dấu cộng trong ô chat, chọn "So sánh 2 model", chọn hai model.
2. Gửi một câu hỏi; hai câu trả lời cùng chạy.
3. Chọn câu tốt hơn; cuộc chat tiếp tục từ câu đó.

**Kết quả mong đợi:** AI chỉ nhớ câu đã chọn; câu kia vẫn mở xem lại được.

**Điều gì có thể sai:**
- Một model lỗi → vẫn chọn được câu còn lại.
- Cả hai model lỗi → thấy lỗi của từng bên, hỏi lại được bằng cả hai model.
- Bấm dừng → giữ phần đã nhận, câu nào đã có chữ thì chọn được.
- Đóng trang trước khi chọn → mở lại vẫn chọn được.
- Chưa chọn mà muốn hỏi tiếp → ô chat khoá và nói phải chọn một câu trước; chữ đang gõ dở không mất.
- Đã chọn ở máy khác → hiện lựa chọn đã lưu, báo cuộc chat vừa thay đổi.
- Chỉ còn một model dùng được → không bật được so sánh, nói rõ lý do.

**Chức năng liên quan:** FR-20

---

## US-06 · Biết mình đã dùng bao nhiêu

**Bối cảnh:** Người dùng muốn biết hôm nay còn hỏi được bao nhiêu, hoặc vừa bị báo hết hạn mức.

**Các bước:**
1. Mở Cài đặt → Mức dùng: thấy token hôm nay của từng model, giờ làm mới và 30 ngày qua.
2. Khi chọn model trong ô chat, thấy model nào còn bao nhiêu.
3. Hết trần của một model → gửi lại chính câu đó bằng model khác.

**Kết quả mong đợi:** Không bao giờ bị chặn mà không biết vì sao và khi nào dùng lại được.

**Điều gì có thể sai:**
- Hết trần khi đang sửa tin → không tin nào bị xoá, chữ đang sửa còn nguyên.
- Mọi model đều hết → nói rõ giờ làm mới.

**Chức năng liên quan:** FR-21 · FR-22

---

## US-07 · Quản trị hạn mức

**Bối cảnh:** Admin giữ cho key miễn phí đủ dùng cho mọi người.

**Các bước:**
1. Mở Quản trị từ menu tài khoản, xem tổng quan 30 ngày rồi xem key còn bao nhiêu ở từng nhà cung cấp.
2. Đặt trần mặc định cho từng model.
3. Tìm một tài khoản, xem mức dùng, đặt trần riêng hoặc cấp quyền admin.

**Kết quả mong đợi:** Trần mới có hiệu lực từ lượt hỏi kế tiếp; mỗi con số ghi rõ từ đâu và lúc nào.

**Điều gì có thể sai:**
- Một nhà cung cấp không trả lời → chỉ thẻ của nó báo lỗi.
- Bị gỡ quyền khi đang mở trang → thao tác kế tiếp bị từ chối.
- Muốn gỡ quyền của chính mình → không được, phải nhờ admin khác.

**Chức năng liên quan:** FR-23 · FR-24 · FR-25

---

## US-08 · Nhờ AI làm việc với ứng dụng khác

**Bối cảnh:** Người dùng có ghi chú, công việc ở ứng dụng khác và muốn AI tra cứu hoặc làm giúp mà không phải rời ô chat.

**Các bước:**
1. Mở Ứng dụng ở thanh bên, chọn một ứng dụng trong chợ, đọc nó làm được gì và dữ liệu đi đâu, rồi bấm cài.
2. Đăng nhập ở trang của ứng dụng đó, được đưa trở lại.
3. Nhờ AI trong cuộc chat bất kỳ; thấy AI đang dùng ứng dụng nào để làm gì.
4. Khi AI muốn thay đổi dữ liệu, xem nó định làm gì rồi cho phép hoặc từ chối.
5. Cần thì tắt ứng dụng trong một cuộc chat, đổi quyền từng công cụ.
6. Gõ `/` để gọi một việc viết sẵn đi kèm ứng dụng đã cài, ví dụ `/notion:tom-tat`.
7. Ứng dụng không có trong chợ thì đặt tên và dán địa chỉ MCP của nó; nếu nó đòi đăng nhập thì xem tên miền sẽ đăng nhập rồi mới bấm tiếp.

**Kết quả mong đợi:** Việc được làm đúng một lần, và không thay đổi nào ở ứng dụng ngoài xảy ra mà người dùng không biết.

**Điều gì có thể sai:**
- Huỷ giữa chừng khi đăng nhập → quay lại trang ứng dụng, nói chưa kết nối, thử lại được.
- Kết nối hết hiệu lực → AI nói rõ và cho kết nối lại, chữ đang gõ không mất.
- Bấm cho phép hai lần, hoặc ở hai tab → chỉ làm một lần.
- Đóng trang khi đang chờ duyệt → mở lại vẫn duyệt được.
- Mất mạng hoặc bấm dừng khi ứng dụng đang ghi → nói không rõ đã xong chưa, không tự làm lại.
- Công cụ bị chặn hoặc bị từ chối → AI nói lý do, không hỏi lại liên tục.
- Địa chỉ tự dán sai, không phải MCP, có quá nhiều công cụ hoặc đòi kiểu đăng nhập chưa hỗ trợ → nói rõ, không lưu, form giữ nguyên chữ đã nhập.
- Gửi tin gọi việc viết sẵn của ứng dụng vừa bị tắt hoặc gỡ → báo không dùng được, chữ không mất.

**Chức năng liên quan:** FR-26 · FR-27 · FR-28 · FR-29 · FR-30 · FR-31 · FR-32

---

## US-09 · Nhờ AI làm một trang web

**Bối cảnh:** Người dùng cần một trang, một trò chơi nhỏ hay một hình vẽ, và muốn thấy nó chạy chứ không đọc code.

**Các bước:**
1. Nhờ AI làm trang; trên máy tính khung xem mở bên cạnh và code hiện dần.
2. AI viết xong thì trang chạy trong khung; trên điện thoại bấm thẻ trong câu trả lời để mở toàn màn hình.
3. Nhờ AI sửa; có bản mới, bản cũ vẫn xem lại được.
4. Xem trang ở cỡ điện thoại, máy tính bảng, máy tính hoặc cỡ tự chọn.
5. Tự sửa code rồi lưu thành bản mới; lần nhờ sau AI làm tiếp từ bản đó.
6. Sao chép code hoặc tải file về.

**Kết quả mong đợi:** Thấy đúng trang AI viết, và trang đó không đọc được tài khoản hay cuộc chat.

**Điều gì có thể sai:**
- Bấm dừng hoặc mất mạng khi đang viết → thẻ ghi "Chưa viết xong", phần đã có vẫn xem được.
- Trang cần ảnh hay dữ liệu từ web → không hiện, vì bị chặn.
- AI chỉ đưa một đoạn HTML → vẫn là khối code bình thường.

**Chức năng liên quan:** FR-33 · FR-42 · FR-43

---

## US-10 · Xem lại và dọn file đã gửi

**Bối cảnh:** Người dùng đã gửi ảnh, PDF, Word, Excel, file chữ ở nhiều cuộc chat, muốn tìm lại một file, xem nó, hoặc không muốn app giữ nó nữa.

**Các bước:**
1. Mở Cài đặt → File của tôi, thấy các file mới nhất trước và dung lượng đã dùng.
2. Bấm một file để xem trong khung lớn; với PDF, Word, Excel còn xem được phần chữ AI đọc.
3. Bấm tên cuộc chat để tới đúng tin nhắn có file đó.
4. Xoá file không cần nữa và xác nhận.

**Kết quả mong đợi:** Biết app đang giữ gì của mình, và thứ đã xoá thì không còn ở đâu.

**Điều gì có thể sai:**
- Xoá nhầm → hộp thoại nói rõ không hoàn tác được trước khi xoá.
- PDF hỏng một trang → các trang khác vẫn xem được.
- Hết 200 MB → tải lên bị từ chối kèm lý do; xoá bớt file rồi gửi tiếp.

**Chức năng liên quan:** FR-44 · FR-45 · FR-46

---

## US-11 · Sửa file Word, Excel cùng AI

**Bối cảnh:** Người dùng có một hợp đồng hoặc bảng tính, muốn AI sửa giúp rồi tự chỉnh nốt mà không phải mở Word, Excel.

**Các bước:**
1. Gửi file kèm yêu cầu, ví dụ "thêm một dòng cho cà phê"; hoặc nhờ AI tạo file mới.
2. Bấm thẻ file dưới câu trả lời để xem bản AI vừa sửa.
3. Bấm "Sửa", chỉnh chữ hoặc ô, bấm "Lưu" để thành bản mới.
4. Tải về, hoặc nhờ AI sửa tiếp từ bản vừa lưu.

**Kết quả mong đợi:** Có file dùng được trong Word, Excel, và mọi bản trước vẫn còn.

**Điều gì có thể sai:**
- AI sửa sai → chọn bản cũ, "Dùng lại bản này".
- Bản mới sẽ thiếu ghi chú, dấu theo dõi chỉnh sửa → app hỏi trước khi lưu.
- AI lưu bản mới trong lúc đang sửa tay → không ghi đè, tải được bản của mình về.

**Chức năng liên quan:** FR-49 · FR-50 · FR-51

---

## US-12 · Gửi cho người khác xem

**Bối cảnh:** Người dùng có một cuộc chat hoặc một trang AI viết, muốn gửi cho người không có tài khoản.

**Các bước:**
1. Bấm "Chia sẻ" ở đầu cuộc chat, hoặc ở khung xem trang.
2. Chọn có kèm ảnh và file hay không, bấm "Tạo link", sao chép rồi gửi.
3. Người nhận mở link và đọc, không cần đăng nhập.
4. Không muốn cho xem nữa → "Tắt link", ngay đó hoặc trong Cài đặt → Link đã chia sẻ.

**Kết quả mong đợi:** Người nhận chỉ thấy nội dung đến lúc chia sẻ; tắt xong thì link hỏng ngay.

**Điều gì có thể sai:**
- Chat tiếp sau khi chia sẻ → phần mới không hiện cho đến khi bấm "Cập nhật nội dung".
- Quên mình đã chia sẻ gì → xem danh sách trong Cài đặt.
- Link đã tắt → người nhận thấy trang báo link không còn dùng được.

**Chức năng liên quan:** FR-54 · FR-55
