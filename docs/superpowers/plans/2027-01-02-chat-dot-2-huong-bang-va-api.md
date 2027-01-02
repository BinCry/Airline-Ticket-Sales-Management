# Hướng đợt 2: bảng dữ liệu và API cho chat nhân viên

Đây là định hướng để duyệt trước, chưa phải kế hoạch từng bước. Kế hoạch chi tiết viết sau khi đợt 1 vào `main`.

Thiết kế gốc: `docs/superpowers/specs/2027-01-02-chat-ho-tro-design.md`, mục 5, 6 và 7.

## 1. Bảng dữ liệu

Một migration chỉ thêm, không sửa bảng cũ. Bản cuối hiện nay là `V38`, nên dự kiến là `V39__create_support_chat.sql`. Kiểm tra lại số trên `main` ngay trước khi mở PR.

```sql
create table support_conversation (
  id bigserial primary key,
  customer_user_id bigint not null references user_account (id) on delete cascade,
  assigned_staff_user_id bigint references user_account (id),
  status varchar(16) not null,
  booking_code varchar(6),
  created_at timestamptz not null,
  last_message_at timestamptz not null,
  claimed_at timestamptz,
  closed_at timestamptz,
  closed_by varchar(16),
  customer_last_read_id bigint not null default 0,
  staff_last_read_id bigint not null default 0,
  version bigint not null default 0,
  constraint ck_support_conversation_status check (status in ('WAITING', 'ACTIVE', 'CLOSED')),
  constraint ck_support_conversation_staff check (
    (status = 'WAITING' and assigned_staff_user_id is null)
    or (status = 'ACTIVE' and assigned_staff_user_id is not null)
    or status = 'CLOSED'
  ),
  constraint ck_support_conversation_closed check (
    (status = 'CLOSED') = (closed_at is not null and closed_by is not null)
  ),
  constraint ck_support_conversation_closed_by check (closed_by in ('CUSTOMER', 'STAFF', 'SYSTEM'))
);

-- Mỗi khách chỉ có một cuộc đang mở, kể cả khi bấm gửi hai lần cùng lúc.
create unique index uk_support_conversation_open
  on support_conversation (customer_user_id) where status <> 'CLOSED';
create index idx_support_conversation_status_time
  on support_conversation (status, last_message_at);

create table support_message (
  id bigserial primary key,
  conversation_id bigint not null references support_conversation (id) on delete cascade,
  sender_type varchar(16) not null,
  sender_user_id bigint references user_account (id) on delete set null,
  body varchar(2000) not null,
  client_message_id uuid,
  created_at timestamptz not null,
  constraint ck_support_message_sender check (sender_type in ('CUSTOMER', 'STAFF', 'SYSTEM')),
  constraint uk_support_message_client unique (conversation_id, client_message_id)
);

create index idx_support_message_conversation on support_message (conversation_id, id);
```

Ba điểm cần để ý khi duyệt:

- Xóa tài khoản khách sẽ xóa luôn cuộc trò chuyện của người đó.
- Cột `assigned_staff_user_id` không tự xóa theo nhân viên: muốn xóa tài khoản nhân viên đang nhận khách thì phải trả cuộc về hàng chờ trước.
- Bảng nằm yên nếu phải lùi bản API, nên không cần migration gỡ.

## 2. API

### Khách: `/api/me/support-chat`, quyền `customer.self_service`

| Việc | Yêu cầu | Trả về |
|---|---|---|
| `GET` | | `CustomerConversation`, hoặc 204 |
| `POST` | `{ message, bookingCode?, clientMessageId }` | 201 `CustomerConversation` |
| `GET /messages?afterId=0` | | `SupportMessage[]`, tối đa 100 |
| `POST /messages` | `{ body, clientMessageId }` | `SupportMessage` |
| `POST /read` | `{ lastMessageId }` | 204 |
| `POST /close` | | `CustomerConversation` |

### Nhân viên: `/api/backoffice/support/conversations`, quyền `backoffice.support`

| Việc | Yêu cầu | Trả về |
|---|---|---|
| `GET ?view=waiting\|mine\|all\|closed&page=0` | | trang 20 `StaffConversation` |
| `GET /{id}` | | `StaffConversation` |
| `GET /{id}/messages?afterId=0` | | `SupportMessage[]`, tối đa 100 |
| `POST /{id}/claim` | `{ takeover: boolean }` | `StaffConversation` |
| `POST /{id}/release`, `POST /{id}/close` | | `StaffConversation` |
| `POST /{id}/messages` | `{ body, clientMessageId }` | `SupportMessage` |
| `POST /{id}/read` | `{ lastMessageId }` | 204 |

### Dữ liệu trả về

```
SupportMessage       { id, senderType, senderName, body, createdAt, clientMessageId }
CustomerConversation { id, status, staffName, bookingCode, createdAt, closedAt, closedBy, unreadCount }
StaffConversation    { ...CustomerConversation, customerName, customerEmail,
                       lastMessagePreview, lastMessageAt, assignedStaffId, assignedToMe }
```

Khách không thấy email hay mã tài khoản của nhân viên, chỉ thấy tên hiển thị.

### Mã lỗi

| Mã | Khi nào |
|---|---|
| 400 | Tin trống, dài quá 2000 ký tự, hoặc mã đặt chỗ không phải 6 ký tự |
| 403 | Không có quyền, hoặc nhân viên không phải người đang nhận |
| 404 | Không có cuộc này; hoặc mã đặt chỗ không thuộc về khách |
| 409 | Khách đã có cuộc đang mở, cuộc đã đóng, hoặc đã có người nhận |
| 429 | Quá 20 tin mỗi phút, hoặc quá 5 cuộc mới mỗi giờ |

## 3. Năm quy tắc dễ làm sai

1. **Khóa cuộc trò chuyện khi thêm tin.** Không khóa thì hai tin lưu cùng lúc có thể xong ngược thứ tự và `afterId` bỏ sót một tin. Dự án đã dùng `PESSIMISTIC_WRITE` ở `BookingRepository`, làm theo cách đó. Nhận, trả lại và kết thúc cũng lấy khóa này.
2. **Gửi lại cùng `clientMessageId`** trả về tin đã lưu, không báo lỗi và không tính vào giới hạn.
3. **Chỉ báo tin sau khi lưu xong** (`afterCommit`), và chỉ gửi mã cuộc trò chuyện, không gửi nội dung.
4. **Khách lấy từ phiên đăng nhập.** Không API nào của khách nhận mã khách hoặc mã cuộc trò chuyện.
5. **Kiểm tra mã đặt chỗ** bằng `BookingService.assertOwnedByAuthenticatedUser` đang có.

## 4. Mã sẽ thêm hoặc chạm

**Mới:** `SupportConversationEntity`, `SupportMessageEntity`, hai repository, `SupportChatService`, `MySupportChatController`, `BackofficeSupportChatController`, và tác vụ đóng cuộc cũ chạy mỗi giờ.

**Sửa:**

| Tệp | Thay đổi |
|---|---|
| `RealtimeFlightStreamService` | Thêm `pushSupportChat(String email, Long conversationId)`, dùng lại kết nối đang có |
| `UserAccountRepository` | Thêm truy vấn email các tài khoản đang hoạt động có quyền `backoffice.support` |
| `packages/shared-types` | Thêm các kiểu ở mục 2 |

`SecurityConfig` không cần đổi: `/api/me/**` đã yêu cầu đăng nhập và `/api/backoffice/support/**` đã yêu cầu quyền hỗ trợ.

## 5. Thứ tự việc

1. Migration, entity, ràng buộc, test trên PostgreSQL thật.
2. Phía khách: bắt đầu, gửi, đọc, kết thúc, giới hạn.
3. Phía nhân viên: danh sách, nhận, nhận thay, trả lại, trả lời, nhật ký.
4. Báo tin ngay và tác vụ đóng cuộc sau 24 giờ.
5. Test tranh chấp: hai nhân viên cùng nhận, hai lần bắt đầu cùng lúc, hai tin cùng lúc, khách A không đọc được của khách B.

PR này có migration nên cần hai người duyệt. Merge vào `main` sẽ tự chạy migration trên máy chủ thật, nên cần có bản sao lưu cơ sở dữ liệu trước khi merge.

## 6. Nối với đợt 1

Đợt 3 thêm tab "Nhân viên" vào khung chat. Câu trả lời "Gặp nhân viên" của đợt 1 chỉ đổi hai nút gọi điện và email thành nút mở tab; phần nhận ý định giữ nguyên.
