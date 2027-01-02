# Thiết kế: trợ lý tra dữ liệu thật và chat với nhân viên

Ngày viết: 02/01/2027. Trạng thái: **chờ duyệt**. Chưa có mã nào được viết theo tài liệu này.

## 1. Mục đích

Nút "Trợ lý AI" hiện chủ yếu trả lời bằng câu soạn sẵn. Thử trên trang thật ngày 02/01/2027:

- Hỏi chuyến Sài Gòn đi Hà Nội ngày 5/1: không có chuyến hay giá.
- Hỏi "chuyen SGN HAN may gio bay": trả lời thời tiết ở "Quận Bay".
- Xin gặp người thật: hướng dẫn xem tình trạng chuyến bay.
- Xin gợi ý du lịch: chờ 15 giây rồi trả câu dự phòng, cả ba lần thử.

Sau khi làm xong, khách hỏi chuyến bay thì thấy chuyến thật, và khi máy không giúp được thì nói chuyện được với nhân viên ngay trong khung chat.

### Mục tiêu

1. Trả lời bằng dữ liệu thật cho ba việc: tìm chuyến, tình trạng chuyến, xem đặt chỗ của mình.
2. Khách đã đăng nhập chat được với nhân viên. Nhân viên trả lời trong khu Chăm sóc khách hàng.
3. Dịch vụ AI hỏng thì hai việc trên vẫn chạy.

### Không làm trong đợt này

- Trợ lý tự đặt vé, thanh toán, hoàn vé hay đổi vé.
- Gửi ảnh hoặc tệp, gọi thoại, báo "đang nhập".
- Gửi email khi nhân viên trả lời lúc khách đã rời trang.
- Chia ca, tự phân việc, chấm điểm nhân viên.
- Tự xóa lịch sử trò chuyện cũ.

### Điều phải tránh

- Trợ lý bịa giờ bay, giá hoặc trạng thái. Không lấy được dữ liệu thì nói rõ là không lấy được.
- Khách này đọc được tin nhắn hoặc đặt chỗ của khách khác.
- Mã đặt chỗ hoặc tin nhắn với nhân viên bị gửi sang dịch vụ AI.

## 2. Các hướng đã cân nhắc

### Cách trợ lý trả lời

| Hướng | Được | Mất |
|---|---|---|
| **Nhận ý định bằng luật, lấy dữ liệu từ API (chọn)** | Nhanh, kiểm thử được, không phụ thuộc AI | Câu hỏi quá lạ phải chuyển sang nhân viên |
| Để AI tự gọi công cụ | Hiểu câu tự nhiên tốt hơn | Dịch vụ AI trên trang thật đang không phản hồi, khó kiểm soát câu trả lời |

### Cách đưa tin nhắn đến ngay

| Hướng | Được | Mất |
|---|---|---|
| **Dùng lại luồng thông báo SSE đang có, kèm tải lại định kỳ (chọn)** | Không thêm thư viện, đã có đăng nhập và tự nối lại | Danh sách kết nối nằm trong bộ nhớ của một máy chủ API |
| WebSocket | Hai chiều | Thêm thư viện, cấu hình proxy và cách đăng nhập riêng |
| Chỉ tải lại định kỳ | Đơn giản nhất | Tin đến chậm, nhiều yêu cầu thừa |

Nếu sau này chạy nhiều máy chủ API, tin vẫn tới nhờ tải lại định kỳ, chỉ chậm hơn.

## 3. Khách nhìn thấy gì

Khung chat có ba tab. Tab "Nhân viên" là phần mới.

```
┌──────────────────────────────────────────┐
│ Trợ lý Vietnam Airlines            ↻  ×  │
│ [ Hỗ trợ ] [ Du lịch ] [ Nhân viên • 1 ] │
├──────────────────────────────────────────┤
│              Ngày 5/1 SGN đi HAN có gì? ▐│
│▌ Có 2 chuyến ngày 05/01/2027:            │
│  ┌──────────────────────────────────┐    │
│  │ AT01270105   05:45 → 07:55       │    │
│  │ Từ 5.000 ₫ · còn 168 ghế         │    │
│  │ [ Chọn chuyến này ]              │    │
│  └──────────────────────────────────┘    │
│  [ Xem tất cả ]   [ Gặp nhân viên ]      │
├──────────────────────────────────────────┤
│ Nhập câu hỏi...                       ➤  │
└──────────────────────────────────────────┘
```

### 3.1 Trợ lý

Thứ tự nhận ý định, khớp cái nào trước thì dùng cái đó:

1. **Gặp nhân viên** ("người thật", "nhân viên", "tổng đài"): nút mở tab Nhân viên, kèm tổng đài và email.
2. **Đặt chỗ**: có cụm "mã đặt chỗ", "booking" hoặc "PNR", hoặc tin nhắn chỉ gồm một mã 6 ký tự. Mã có thể toàn chữ cái, nên so với tên địa điểm trước; mã toàn chữ chỉ nhận khi khách gõ chữ hoa.
3. **Tình trạng chuyến**: có mã chuyến dạng `AT02270103` hoặc `VN5201`.
4. **Tìm chuyến**: có hai địa điểm, hoặc một địa điểm kèm từ về chuyến bay, giá vé.
5. **Thời tiết**: chỉ khi có cụm rõ nghĩa như "thời tiết", "nhiệt độ". Bỏ từ đơn "gio" vì nó trùng với "giờ".
6. Còn lại: câu hỏi thường gặp ở tab Hỗ trợ, AI ở tab Du lịch.

Quy tắc trả lời:

- **Tìm chuyến:** nhận tên thành phố có dấu, không dấu, mã sân bay và tên quen dùng (Sài Gòn, TP.HCM, HCM). Nhận ngày dạng "hôm nay", "mai", "5/1", "05/01/2027". Ngày không có năm thì lấy lần gần nhất chưa qua.
- **Thiếu thông tin:** hỏi đúng một phần còn thiếu, và nhớ các phần khách đã nói trong cuộc trò chuyện.
- **Nhiều chuyến:** hiện tối đa 3 thẻ, mặc định 1 người lớn, kèm liên kết sang trang kết quả.
- **Đặt chỗ, đã đăng nhập:** trình duyệt gọi `GET /api/bookings/manage/{code}` bằng phiên của khách. API đã tự chặn đơn không thuộc về khách. Thẻ chỉ hiện hành trình, giờ bay, trạng thái, tổng tiền.
- **Đặt chỗ, chưa đăng nhập:** đưa liên kết sang trang Quản lý đặt chỗ để xác minh bằng email và OTP.
- **API lỗi:** nói chưa lấy được dữ liệu, kèm liên kết sang trang tương ứng.
- **AI du lịch:** tổng thời gian chờ giảm từ 15 xuống 6 giây. Hết giờ thì trả gợi ý dự phòng.
- **Không gửi sang AI:** tin được nhận là hỏi về đặt chỗ, và câu trả lời của nó, bị loại khỏi lịch sử gửi sang dịch vụ AI.

Sửa kèm: câu hướng dẫn tra đặt chỗ đổi từ "họ tên" sang email và OTP; liên kết trong chat chuyển trang không tải lại; cuộc trò chuyện với trợ lý được giữ trong `sessionStorage` và xóa khi đăng xuất.

### 3.2 Chat với nhân viên

- **Chưa đăng nhập:** tab hiện nút Đăng nhập, tổng đài và email.
- **Bắt đầu:** khách viết nội dung và có thể điền mã đặt chỗ. Mã được API kiểm tra là của khách.
- **Đang chờ:** "Đã gửi. Nhân viên sẽ trả lời tại đây." Sau 3 phút chưa ai nhận thì hiện thêm tổng đài.
- **Đang trò chuyện:** hiện tên nhân viên. Khách rời trang rồi quay lại vẫn thấy toàn bộ tin.
- **Tin mới khi khung đang đóng:** nút chat hiện số tin chưa đọc.
- **Kết thúc:** khách hoặc nhân viên bấm Kết thúc. Khách xem lại được cuộc gần nhất và có thể mở cuộc mới.
- **Nhắc an toàn:** dòng cố định "Không gửi mật khẩu, OTP hoặc số thẻ".
- Mỗi khách có tối đa một cuộc đang mở.

Nội dung đã nói với trợ lý không tự gửi sang nhân viên. Câu hỏi cuối được điền sẵn vào ô nhập để khách tự quyết định có gửi hay không.

## 4. Nhân viên nhìn thấy gì

Trang Chăm sóc khách hàng có hai mục: **Trò chuyện** và **Email vé** (giữ nguyên trang hiện tại).

```
┌ Chờ nhận (2) · Của tôi (1) · Tất cả · Đã đóng ───────────────┐
│ Trần Quốc Bảo     2 phút │ Trần Quốc Bảo · Đơn A6C2P1       │
│ "Tôi muốn hoàn vé..."    │ ▌ Tôi muốn hoàn vé ngày mai      │
│ ─────────────────────────│                                  │
│ Lê Thu Hà         5 phút │ [ Nhận cuộc này ]                │
│ "Không thấy email vé"    │ (ô trả lời mở sau khi nhận)      │
└──────────────────────────┴──────────────────────────────────┘
```

- Ai có quyền `backoffice.support` đều xem được. Chỉ người đang nhận mới trả lời được.
- Hai người cùng bấm Nhận: một người được, người kia thấy "Đã có nhân viên khác nhận".
- **Trả lại hàng chờ:** người đang nhận trả cuộc về trạng thái chờ.
- **Nhận thay:** nhân viên khác nhận thay được sau khi bấm xác nhận, dùng khi đồng nghiệp vắng.
- Mã đặt chỗ là liên kết sang trang Bán vé nội bộ. Trang đó đã tự tìm theo `?bookingCode=`, không cần sửa.
- Có thông báo khi có cuộc mới, hoặc khi khách của mình nhắn.

## 5. Dữ liệu

Một migration mới, chỉ thêm bảng. Dự kiến là `V39`, số cuối cùng lấy theo `main` lúc làm.

**`support_conversation`**

| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | bigserial | khóa chính |
| customer_user_id | bigint, not null | → `user_account` |
| assigned_staff_user_id | bigint | → `user_account`, trống khi chờ |
| status | varchar(16), not null | `WAITING`, `ACTIVE`, `CLOSED` |
| booking_code | varchar(6) | không bắt buộc |
| created_at, last_message_at | timestamptz, not null | |
| claimed_at, closed_at | timestamptz | |
| closed_by | varchar(16) | `CUSTOMER`, `STAFF`, `SYSTEM` |
| customer_last_read_id, staff_last_read_id | bigint, mặc định 0 | tính số tin chưa đọc |
| version | bigint, not null | chống hai người sửa cùng lúc |

- Chỉ mục duy nhất trên `customer_user_id` với `status <> 'CLOSED'`: bảo đảm mỗi khách một cuộc đang mở.
- Chỉ mục `(status, last_message_at)` cho danh sách của nhân viên.
- Ràng buộc: `ACTIVE` phải có nhân viên, `WAITING` thì không.

**`support_message`**

| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | bigserial | cũng là thứ tự hiển thị |
| conversation_id | bigint, not null | → `support_conversation` |
| sender_type | varchar(16), not null | `CUSTOMER`, `STAFF`, `SYSTEM` |
| sender_user_id | bigint | trống với `SYSTEM` |
| body | varchar(2000), not null | văn bản thuần |
| client_message_id | uuid | chống gửi trùng khi mạng chập chờn |
| created_at | timestamptz, not null | |

- Duy nhất trên `(conversation_id, client_message_id)`.
- Chỉ mục `(conversation_id, id)`.
- Khi thêm tin phải khóa dòng của cuộc trò chuyện. Nếu không, hai tin lưu cùng lúc có thể xong ngược thứ tự và `afterId` bỏ sót một tin.

### Vòng đời

```
            nhận                    kết thúc
 WAITING ─────────► ACTIVE ───────────────► CLOSED
    ▲                 │                        ▲
    └── trả lại ──────┘                        │
    └── kết thúc, hoặc 24 giờ không có tin ────┘
```

Tác vụ chạy mỗi giờ đóng các cuộc `WAITING` và `ACTIVE` không có tin trong 24 giờ, với `closed_by = SYSTEM`. Gửi tin vào cuộc đã đóng trả lỗi 409.

## 6. API

Khách, cần quyền `customer.self_service`. Khách luôn được lấy từ phiên đăng nhập, không nhận mã khách từ yêu cầu:

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| GET | `/api/me/support-chat` | Cuộc đang mở, hoặc cuộc gần nhất; 204 nếu chưa có |
| POST | `/api/me/support-chat` | Bắt đầu: `message`, `bookingCode?`, `clientMessageId` |
| GET | `/api/me/support-chat/messages?afterId=` | Tin mới hơn `afterId`, tối đa 100 mỗi lần; web gọi tiếp tới khi hết |
| POST | `/api/me/support-chat/messages` | Gửi: `body`, `clientMessageId` |
| POST | `/api/me/support-chat/read` | Đánh dấu đã đọc tới `lastMessageId` |
| POST | `/api/me/support-chat/close` | Kết thúc |

Nếu khách đã có cuộc đang mở, POST bắt đầu trả 409 và web tải lại cuộc đó.

Nhân viên, cần quyền `backoffice.support`, tiền tố `/api/backoffice/support/conversations`:

| Phương thức | Đường dẫn | Việc |
|---|---|---|
| GET | `?view=waiting\|mine\|all\|closed&page=` | Danh sách, 20 cuộc mỗi trang |
| GET | `/{id}` và `/{id}/messages?afterId=` | Chi tiết và tin nhắn |
| POST | `/{id}/claim` | Nhận; `takeover: true` để nhận thay |
| POST | `/{id}/release` | Trả lại hàng chờ |
| POST | `/{id}/messages`, `/{id}/read`, `/{id}/close` | Trả lời, đã đọc, kết thúc |

Mã lỗi: 403 sai quyền hoặc không phải người đang nhận, 404 không có, 409 trạng thái đã đổi, 429 gửi quá nhanh.

Giới hạn, dùng `RequestRateLimiter` có sẵn: 20 tin mỗi phút mỗi người, 5 cuộc mới mỗi giờ mỗi khách.

### Báo tin ngay

- Dùng lại `GET /api/notifications/stream`, thêm sự kiện `support-chat` chỉ chứa mã cuộc trò chuyện. Không đưa nội dung tin vào sự kiện.
- Chỉ phát sau khi dữ liệu đã lưu xong (`afterCommit`), giống thông báo chuyến bay hiện có.
- Tin của khách báo cho người đang nhận. Cuộc đang chờ báo cho các tài khoản đang hoạt động có quyền hỗ trợ.
- Web nhận sự kiện thì tải tin mới theo `afterId`. Khi khung chat đang mở còn tải lại mỗi 20 giây và mỗi lần nối lại.
- Bản web cũ bỏ qua sự kiện lạ nên không bị ảnh hưởng.

### Nhật ký

Ghi khi nhận, nhận thay, trả lại và kết thúc bởi nhân viên: `support.chat.claim`, `support.chat.takeover`, `support.chat.release`, `support.chat.close`. Không ghi nội dung tin nhắn. Trang nhật ký cần thêm nhãn tiếng Việt.

## 7. An toàn

- Mọi truy vấn phía khách lọc theo mã khách trong phiên đăng nhập.
- Tin hiển thị dạng văn bản thuần, không dựng HTML.
- Tin với nhân viên lưu trong cơ sở dữ liệu. Cần nói rõ điều này ở màn hình bắt đầu.
- Đăng xuất thì xóa nội dung chat khỏi màn hình và bộ nhớ trình duyệt.

## 8. Kiểm thử

Viết test trước khi viết mã.

- **Web, đơn vị:** các câu hỏi lỗi ở mục 1, tên thành phố, ngày, hỏi lại phần thiếu, API lỗi, mã đặt chỗ không lọt sang AI.
- **API, đơn vị:** chuyển trạng thái, quyền, giới hạn tần suất, gửi trùng, chỉ báo tin sau khi lưu.
- **PostgreSQL thật:** migration, hai nhân viên cùng nhận, hai lần bắt đầu cùng lúc, khách A không đọc được cuộc của khách B.
- **Trình duyệt:** khách nhắn, nhân viên nhận và trả lời; mất mạng rồi nối lại; màn hình điện thoại; dùng bàn phím.
- Chạy lại toàn bộ bộ test hiện có.

Hoàn thành khi: bốn câu hỏi ở mục 1 đều có câu trả lời đúng, và trong điều kiện bình thường tin giữa khách với nhân viên hiện trong vòng 2 giây.

## 9. Thứ tự làm và phát hành

1. **Đợt 1, trợ lý:** chỉ sửa web, không đổi API hay dữ liệu. Nút "Gặp nhân viên" tạm hiện tổng đài và email.
2. **Đợt 2, chat nhân viên phía API:** migration, API, sự kiện, test.
3. **Đợt 3, chat nhân viên phía web:** tab của khách và trang của nhân viên.

Mỗi đợt một nhánh và một PR. Đợt 2 có migration nên cần hai người duyệt theo `AGENTS.md`. API phải chạy trước web; nếu API chưa có, tab Nhân viên hiện tổng đài thay vì báo lỗi. Nếu phải lùi bản, hai bảng mới nằm yên và không ảnh hưởng phần cũ.

Các bản sửa hiện chưa commit nên đi PR riêng trước, vì cũng chạm trang nhân viên và `globals.css`.

## 10. Việc còn mở

- Chưa biết vì sao dịch vụ AI trên trang thật luôn hết giờ. Cần người có quyền Coolify xem log của web, tìm dòng `[chatbot-travel]`.
- Lịch bay mẫu do `V30` tạo chỉ đến hết 01/02/2027. Sau ngày đó trợ lý sẽ báo không có chuyến, trừ khi có thêm lịch.

## 11. Các điểm người viết tự chọn, cần xem lại khi duyệt

1. Chat nhân viên chỉ dành cho khách đã đăng nhập.
2. Nội dung nói với trợ lý không tự chuyển cho nhân viên.
3. Tự đóng cuộc sau 24 giờ không có tin.
4. Lịch sử trò chuyện được giữ lại, chưa tự xóa.
5. Không gửi email khi khách đã rời trang.
