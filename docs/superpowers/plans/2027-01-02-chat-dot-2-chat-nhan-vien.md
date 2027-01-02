# Kế hoạch đợt 2: chat trực tiếp với nhân viên

**Mục tiêu:** khách đã đăng nhập nhắn được với nhân viên ngay trong khung chat; nhân viên nhận và trả lời trong khu Chăm sóc khách hàng.

**Cách làm:** hai bảng mới, một service giữ toàn bộ luật chuyển trạng thái dưới khóa của dòng cuộc trò chuyện, hai controller. Web nhận tin qua luồng SSE đang có và tải lại mỗi 20 giây.

**Thiết kế:** `docs/superpowers/specs/2027-01-02-chat-ho-tro-design.md`. **Bảng và API đã duyệt:** `2027-01-02-chat-dot-2-huong-bang-va-api.md`, gọi tắt là "tài liệu hướng".

Nhánh `feat/chat-nhan-vien`, tách từ nhánh của PR #115. Gộp đợt 2 (API) và đợt 3 (web) của thiết kế vào một PR. Không merge.

## Ràng buộc chung

- Chỉ thêm bảng, không sửa bảng cũ. Không thêm thư viện, biến môi trường hay quyền mới.
- Khách luôn lấy từ phiên đăng nhập. Không API nào của khách nhận mã khách hoặc mã cuộc trò chuyện.
- Tin tối đa 2000 ký tự, hiển thị văn bản thuần. Không ghi nội dung tin vào nhật ký, sự kiện hay log.
- Giới hạn: 20 tin mỗi phút mỗi người, 5 cuộc mới mỗi giờ mỗi khách.
- Comment và commit bằng tiếng Việt.

## Điểm khác với tài liệu hướng

1. Sự kiện là `{"conversationId":1,"kind":"MESSAGE"}` hoặc `kind: "UPDATE"`, để web biết khi nào cần báo tin mới. Vẫn không có nội dung tin.
2. Danh sách của nhân viên trả thêm `waitingCount` và `mineCount` để hiện số trên tab.
3. Gửi lại yêu cầu bắt đầu với cùng `clientMessageId` trả về cuộc đã tạo, không báo 409.
4. Kiểu dữ liệu đặt ở `apps/web/src/lib`, vì web không dùng `packages/shared-types` cho các API khác.

## Những tình huống dễ gây lỗi cho người dùng

| Tình huống | Kết quả mong đợi | Test ở việc |
|---|---|---|
| Mạng chập chờn, khách bấm gửi lại | Chỉ một tin | 1, 3 |
| Hai nhân viên cùng bấm Nhận | Một người được, người kia thấy lý do | 1, 4 |
| Nhân viên kết thúc lúc khách đang gõ | Báo đã kết thúc, giữ nội dung đang gõ | 3 |
| Đăng xuất hoặc đổi tài khoản khi đang tải | Không hiện tin của người trước | 3 |
| API chưa có bản mới | Tab hiện tổng đài, không báo lỗi đỏ | 3 |

## Việc 1: bảng dữ liệu và luật trò chuyện

**Tạo:** `V39__create_support_chat.sql`, `SupportConversationEntity`, `SupportMessageEntity`, `SupportConversationRepository`, `SupportMessageRepository`, `SupportChatService`, `ForbiddenException`, các DTO. **Sửa:** `UserAccountRepository` (email nhân viên hỗ trợ đang hoạt động), `RealtimeFlightStreamService.pushSupportChat(email, conversationId, kind)`.

- [ ] Test `SupportChatServiceTest` (chạy trong CI, kho dữ liệu giả lập):
  - nhận cuộc đang chờ; nhận cuộc của người khác trả 409; nhận thay thành công và ghi `support.chat.takeover`
  - trả lời, trả lại, kết thúc khi không phải người đang nhận trả 403; cuộc đã đóng trả 409
  - gửi lại cùng mã trả tin cũ, không tính giới hạn; tin thứ 21 trong một phút trả 429
  - chỉ báo tin sau khi lưu xong; đơn không thuộc khách trả 404 và không tạo cuộc
- [ ] Test `SupportChatPostgresIntegrationTest` (PostgreSQL thật, bật bằng `LOYALTY_TEST_DB_URL`):
  - hai nhân viên cùng nhận, đúng một người được; hai lần bắt đầu cùng lúc, đúng một cuộc
  - nhiều tin cùng lúc không bị `afterId` bỏ sót; khách A không thấy gì của khách B
  - cuộc im lặng quá 24 giờ được đóng bởi `SYSTEM`, cuộc mới hơn thì không
- [ ] Viết mã tới khi đạt, rồi commit.

## Việc 2: API

**Tạo:** `MySupportChatController`, `BackofficeSupportChatController`, `SupportChatCleanupScheduler` (mỗi giờ). Đường dẫn và mã lỗi theo mục 2 của tài liệu hướng.

- [ ] Test `SupportChatControllerTest`: chưa đăng nhập 401; khách gọi API nhân viên 403; nhân viên thiếu quyền khách gọi API khách 403; tin trống, quá 2000 ký tự hoặc mã đặt chỗ sai dạng 400; chưa có cuộc nào 204; bắt đầu 201.
- [ ] Viết mã, chạy toàn bộ test API, commit.

## Việc 3: tab Nhân viên của khách

**Tạo:** `src/lib/support-chat-api.ts` (kiểu, kiểm tra dữ liệu, lời gọi), `src/lib/support-chat-messages.ts` (`mergeSupportMessages`, `fetchNewMessages`), `src/components/use-support-chat.ts`, `src/components/support-chat-panel.tsx`. **Sửa:** `chatbot-widget.tsx`, `chat-message-view.tsx`, `chat-assistant-reply.ts`, `realtime-notification-keeper.tsx`, `globals.css`.

- [ ] Test đơn vị: gộp tin không trùng và đúng thứ tự; tải tiếp khi đủ 100 tin; dữ liệu sai bị từ chối; câu trả lời "Gặp nhân viên" có nút mở tab và vẫn có tổng đài, email.
- [ ] Test trình duyệt `support-chat.spec.ts`: chưa đăng nhập; bắt đầu, chờ, nhận trả lời; gửi lỗi rồi gửi lại cùng mã; cuộc bị kết thúc giữa chừng; API 404; số tin chưa đọc khi khung đóng; đăng xuất; điện thoại.
- [ ] Viết mã, commit.

## Việc 4: màn hình của nhân viên

**Tạo:** `backoffice-support-chat.tsx`, `backoffice-support-workspace.tsx` (hai mục Trò chuyện và Email vé). **Sửa:** trang `[module]`, nhãn nhật ký, test cũ mở trang hỗ trợ.

- [ ] Test trình duyệt: danh sách và số đếm; nhận rồi trả lời; người khác nhận trước; nhận thay có xác nhận; trả lại; kết thúc; điện thoại không tràn ngang.
- [ ] Viết mã, commit.

## Việc 5: kiểm tra và mở PR

- [ ] Chạy API thật với PostgreSQL tạm và web thật: khách nhắn, nhân viên nhận và trả lời ở hai trình duyệt, tin tới trong 2 giây.
- [ ] Rà soát toàn nhánh, chạy `detect-changes`, đẩy nhánh, mở PR nhắm vào `feat/chat-tro-ly-du-lieu-that`, đợi CI. Không merge.

Khi phát hành: PR có migration nên cần hai người duyệt và một bản sao lưu cơ sở dữ liệu trước khi merge. Nếu phải lùi bản, hai bảng mới nằm yên.
