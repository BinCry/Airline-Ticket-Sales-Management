-- Chat trực tiếp giữa khách và nhân viên. Chỉ thêm bảng mới, không sửa dữ liệu cũ.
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
create index idx_support_conversation_customer on support_conversation (customer_user_id, id);
create index idx_support_conversation_staff on support_conversation (assigned_staff_user_id, status);
create index idx_support_conversation_status_time on support_conversation (status, last_message_at);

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
