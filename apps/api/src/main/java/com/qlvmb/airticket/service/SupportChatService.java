package com.qlvmb.airticket.service;

import com.qlvmb.airticket.domain.dto.CustomerConversationResponse;
import com.qlvmb.airticket.domain.dto.SendSupportMessageRequest;
import com.qlvmb.airticket.domain.dto.StaffConversationPageResponse;
import com.qlvmb.airticket.domain.dto.StaffConversationResponse;
import com.qlvmb.airticket.domain.dto.StartSupportChatRequest;
import com.qlvmb.airticket.domain.dto.SupportMessageResponse;
import com.qlvmb.airticket.domain.entity.AuditLogEntity;
import com.qlvmb.airticket.domain.entity.SupportConversationEntity;
import com.qlvmb.airticket.domain.entity.SupportMessageEntity;
import com.qlvmb.airticket.domain.entity.UserAccountEntity;
import com.qlvmb.airticket.exception.BadRequestException;
import com.qlvmb.airticket.exception.ConflictException;
import com.qlvmb.airticket.exception.ForbiddenException;
import com.qlvmb.airticket.exception.NotFoundException;
import com.qlvmb.airticket.repository.AuditLogRepository;
import com.qlvmb.airticket.repository.SupportConversationRepository;
import com.qlvmb.airticket.repository.SupportMessageRepository;
import com.qlvmb.airticket.repository.UserAccountRepository;
import com.qlvmb.airticket.security.AuthenticatedUser;
import com.qlvmb.airticket.security.PermissionCode;
import com.qlvmb.airticket.security.RequestRateLimiter;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

// Chat giữa khách và nhân viên. Mọi thay đổi đều khóa dòng cuộc trò chuyện trước,
// nên mã tin tăng đúng thứ tự lưu xong và đọc tiếp theo afterId không bỏ sót.
@Service
public class SupportChatService {

  private static final int PAGE_SIZE = 20;
  private static final int PREVIEW_LENGTH = 120;
  private static final int MESSAGES_PER_MINUTE = 20;
  private static final int CONVERSATIONS_PER_HOUR = 5;
  private static final Duration MESSAGE_WINDOW = Duration.ofMinutes(1);
  private static final Duration CONVERSATION_WINDOW = Duration.ofHours(1);
  private static final String EVENT_MESSAGE = "MESSAGE";
  private static final String EVENT_UPDATE = "UPDATE";
  private static final String NOT_FOUND_MESSAGE = "Không tìm thấy cuộc trò chuyện.";
  private static final String CLOSED_MESSAGE = "Cuộc trò chuyện đã kết thúc.";
  private static final String ALREADY_OPEN_MESSAGE = "Bạn đang có một cuộc trò chuyện chưa kết thúc.";

  private final SupportConversationRepository conversations;
  private final SupportMessageRepository messages;
  private final UserAccountRepository users;
  private final AuditLogRepository auditLogs;
  private final BookingService bookingService;
  private final RequestRateLimiter rateLimiter;
  private final RealtimeFlightStreamService streamService;

  public SupportChatService(
      SupportConversationRepository conversations,
      SupportMessageRepository messages,
      UserAccountRepository users,
      AuditLogRepository auditLogs,
      BookingService bookingService,
      RequestRateLimiter rateLimiter,
      RealtimeFlightStreamService streamService
  ) {
    this.conversations = conversations;
    this.messages = messages;
    this.users = users;
    this.auditLogs = auditLogs;
    this.bookingService = bookingService;
    this.rateLimiter = rateLimiter;
    this.streamService = streamService;
  }

  // Cuộc mở luôn là cuộc mới nhất, vì chỉ mở được cuộc mới khi cuộc trước đã đóng.
  @Transactional(readOnly = true)
  public Optional<CustomerConversationResponse> getCurrent(AuthenticatedUser customer) {
    return conversations.findLatestIdByCustomer(customer.userId())
        .flatMap(conversations::findById)
        .map(this::toCustomerResponse);
  }

  @Transactional
  public CustomerConversationResponse start(AuthenticatedUser customer, StartSupportChatRequest request) {
    String body = normalizeBody(request.message());
    SupportConversationEntity latest = conversations.findLatestIdByCustomer(customer.userId())
        .flatMap(conversations::findById)
        .orElse(null);

    if (latest != null) {
      // Yêu cầu trước đã lưu xong nhưng phản hồi bị mất trên đường về.
      if (messages.findByConversationIdAndClientMessageId(latest.getId(), request.clientMessageId()).isPresent()) {
        return toCustomerResponse(latest);
      }
      if (!latest.isClosed()) {
        throw new ConflictException(ALREADY_OPEN_MESSAGE);
      }
    }

    String rateKey = "support-chat-start:" + customer.userId();
    rateLimiter.assertAllowed(rateKey, CONVERSATIONS_PER_HOUR, CONVERSATION_WINDOW,
        "Bạn đã mở nhiều cuộc trò chuyện trong một giờ qua. Vui lòng thử lại sau hoặc gọi tổng đài.");

    String bookingCode = null;
    if (request.bookingCode() != null) {
      bookingCode = request.bookingCode().toUpperCase(Locale.ROOT);
      bookingService.assertOwnedByAuthenticatedUser(bookingCode, customer);
    }

    OffsetDateTime now = OffsetDateTime.now();
    UserAccountEntity account = users.getReferenceById(customer.userId());
    SupportConversationEntity conversation;
    try {
      conversation = conversations.saveAndFlush(SupportConversationEntity.open(account, bookingCode, now));
    } catch (DataIntegrityViolationException exception) {
      throw new ConflictException(ALREADY_OPEN_MESSAGE);
    }
    messages.save(SupportMessageEntity.create(conversation.getId(), SupportMessageEntity.SENDER_CUSTOMER,
        account, body, request.clientMessageId(), now));
    rateLimiter.record(rateKey, CONVERSATION_WINDOW);
    notifyStaff(conversation, EVENT_MESSAGE);
    return toCustomerResponse(conversation);
  }

  @Transactional(readOnly = true)
  public List<SupportMessageResponse> getCustomerMessages(AuthenticatedUser customer, long afterId) {
    return conversations.findLatestIdByCustomer(customer.userId())
        .map(id -> findMessages(id, afterId))
        .orElseGet(List::of);
  }

  @Transactional
  public SupportMessageResponse sendCustomerMessage(AuthenticatedUser customer, SendSupportMessageRequest request) {
    return sendMessage(lockCurrent(customer), customer, SupportMessageEntity.SENDER_CUSTOMER, request);
  }

  @Transactional
  public void markReadByCustomer(AuthenticatedUser customer, long lastMessageId) {
    SupportConversationEntity conversation = lockCurrent(customer);
    conversation.markReadByCustomer(Math.min(lastMessageId, messages.findLastId(conversation.getId())));
  }

  @Transactional
  public CustomerConversationResponse closeByCustomer(AuthenticatedUser customer) {
    SupportConversationEntity conversation = lockCurrent(customer);
    if (!conversation.isClosed()) {
      notifyStaff(conversation, EVENT_UPDATE);
      conversation.close(SupportConversationEntity.CLOSED_BY_CUSTOMER, OffsetDateTime.now());
      notifyCustomer(conversation, EVENT_UPDATE);
    }
    return toCustomerResponse(conversation);
  }

  @Transactional(readOnly = true)
  public StaffConversationPageResponse getStaffConversations(AuthenticatedUser staff, String view, int page) {
    String waiting = SupportConversationEntity.STATUS_WAITING;
    String active = SupportConversationEntity.STATUS_ACTIVE;
    Sort newestFirst = Sort.by(Sort.Direction.DESC, "lastMessageAt", "id");
    int safePage = Math.max(page, 0);

    Page<SupportConversationEntity> result = switch (view) {
      // Khách chờ lâu nhất nằm trên cùng.
      case "waiting" -> conversations.findByStatusIn(List.of(waiting),
          PageRequest.of(safePage, PAGE_SIZE, Sort.by("createdAt", "id")));
      case "mine" -> conversations.findByAssignedStaffIdAndStatus(staff.userId(), active,
          PageRequest.of(safePage, PAGE_SIZE, newestFirst));
      case "all" -> conversations.findByStatusIn(List.of(waiting, active),
          PageRequest.of(safePage, PAGE_SIZE, newestFirst));
      case "closed" -> conversations.findByStatusIn(List.of(SupportConversationEntity.STATUS_CLOSED),
          PageRequest.of(safePage, PAGE_SIZE, newestFirst));
      default -> throw new BadRequestException("Danh sách cần xem không hợp lệ.");
    };

    return new StaffConversationPageResponse(
        toStaffResponses(result.getContent(), staff),
        result.getNumber(),
        result.getTotalPages(),
        result.getTotalElements(),
        conversations.countByStatus(waiting),
        conversations.countByAssignedStaffIdAndStatus(staff.userId(), active)
    );
  }

  @Transactional(readOnly = true)
  public StaffConversationResponse getStaffConversation(AuthenticatedUser staff, Long id) {
    return toStaffResponse(
        conversations.findById(id).orElseThrow(() -> new NotFoundException(NOT_FOUND_MESSAGE)), staff);
  }

  @Transactional(readOnly = true)
  public List<SupportMessageResponse> getStaffMessages(Long id, long afterId) {
    if (!conversations.existsById(id)) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    return findMessages(id, afterId);
  }

  @Transactional
  public StaffConversationResponse claim(AuthenticatedUser staff, Long id, boolean takeover) {
    SupportConversationEntity conversation = lockOpen(id);
    if (conversation.isAssignedTo(staff.userId())) {
      return toStaffResponse(conversation, staff);
    }

    boolean hasOwner = conversation.getAssignedStaff() != null;
    if (hasOwner && !takeover) {
      throw new ConflictException("Đã có nhân viên khác nhận cuộc trò chuyện này.");
    }

    OffsetDateTime now = OffsetDateTime.now();
    UserAccountEntity account = users.getReferenceById(staff.userId());
    conversation.assignTo(account, now);
    writeAudit(account, conversation, hasOwner ? "support.chat.takeover" : "support.chat.claim",
        hasOwner ? "Nhận thay cuộc trò chuyện" : "Nhận cuộc trò chuyện", now);
    notifyCustomer(conversation, EVENT_UPDATE);
    notifyAllStaff(conversation, EVENT_UPDATE);
    return toStaffResponse(conversation, staff);
  }

  @Transactional
  public StaffConversationResponse release(AuthenticatedUser staff, Long id) {
    SupportConversationEntity conversation = lockAssigned(staff, id);
    conversation.returnToQueue();
    writeAudit(users.getReferenceById(staff.userId()), conversation, "support.chat.release",
        "Trả lại hàng chờ cuộc trò chuyện", OffsetDateTime.now());
    notifyCustomer(conversation, EVENT_UPDATE);
    notifyAllStaff(conversation, EVENT_UPDATE);
    return toStaffResponse(conversation, staff);
  }

  @Transactional
  public StaffConversationResponse closeByStaff(AuthenticatedUser staff, Long id) {
    SupportConversationEntity conversation = lockAssigned(staff, id);
    OffsetDateTime now = OffsetDateTime.now();
    conversation.close(SupportConversationEntity.CLOSED_BY_STAFF, now);
    writeAudit(users.getReferenceById(staff.userId()), conversation, "support.chat.close",
        "Kết thúc cuộc trò chuyện", now);
    notifyCustomer(conversation, EVENT_UPDATE);
    notifyAllStaff(conversation, EVENT_UPDATE);
    return toStaffResponse(conversation, staff);
  }

  @Transactional
  public SupportMessageResponse sendStaffMessage(
      AuthenticatedUser staff,
      Long id,
      SendSupportMessageRequest request
  ) {
    SupportConversationEntity conversation = lock(id);
    if (!conversation.isClosed()) {
      assertAssigned(conversation, staff);
    }
    return sendMessage(conversation, staff, SupportMessageEntity.SENDER_STAFF, request);
  }

  @Transactional
  public void markReadByStaff(AuthenticatedUser staff, Long id, long lastMessageId) {
    SupportConversationEntity conversation = lock(id);
    assertAssigned(conversation, staff);
    conversation.markReadByStaff(Math.min(lastMessageId, messages.findLastId(id)));
  }

  @Transactional(readOnly = true)
  public List<Long> findIdleConversationIds(OffsetDateTime cutoff) {
    return conversations.findIdleIds(cutoff);
  }

  // Kiểm tra lại sau khi khóa, vì khách có thể vừa nhắn thêm.
  @Transactional
  public void closeIdle(Long id, OffsetDateTime cutoff) {
    SupportConversationEntity conversation = lock(id);
    if (conversation.isClosed() || !conversation.getLastMessageAt().isBefore(cutoff)) {
      return;
    }
    notifyStaff(conversation, EVENT_UPDATE);
    conversation.close(SupportConversationEntity.CLOSED_BY_SYSTEM, OffsetDateTime.now());
    notifyCustomer(conversation, EVENT_UPDATE);
  }

  private SupportMessageResponse sendMessage(
      SupportConversationEntity conversation,
      AuthenticatedUser sender,
      String senderType,
      SendSupportMessageRequest request
  ) {
    String body = normalizeBody(request.body());
    UUID clientMessageId = request.clientMessageId();
    SupportMessageEntity saved = messages
        .findByConversationIdAndClientMessageId(conversation.getId(), clientMessageId)
        .orElse(null);
    if (saved != null) {
      if (!senderType.equals(saved.getSenderType())) {
        throw new ConflictException("Mã tin nhắn đã được sử dụng.");
      }
      return toMessageResponse(saved);
    }
    if (conversation.isClosed()) {
      throw new ConflictException(CLOSED_MESSAGE);
    }

    rateLimiter.consume("support-chat-message:" + sender.userId(), MESSAGES_PER_MINUTE, MESSAGE_WINDOW,
        "Bạn đang gửi quá nhanh. Vui lòng chờ một phút rồi gửi tiếp.");

    OffsetDateTime now = OffsetDateTime.now();
    SupportMessageEntity message = messages.save(SupportMessageEntity.create(conversation.getId(), senderType,
        users.getReferenceById(sender.userId()), body, clientMessageId, now));
    conversation.touch(now);
    // Bên kia nhận báo tin mới; bên gửi chỉ cần cập nhật các tab khác.
    boolean fromCustomer = SupportMessageEntity.SENDER_CUSTOMER.equals(senderType);
    notifyStaff(conversation, fromCustomer ? EVENT_MESSAGE : EVENT_UPDATE);
    notifyCustomer(conversation, fromCustomer ? EVENT_UPDATE : EVENT_MESSAGE);
    return toMessageResponse(message);
  }

  private SupportConversationEntity lock(Long id) {
    return conversations.lockById(id).orElseThrow(() -> new NotFoundException(NOT_FOUND_MESSAGE));
  }

  private SupportConversationEntity lockCurrent(AuthenticatedUser customer) {
    return lock(conversations.findLatestIdByCustomer(customer.userId())
        .orElseThrow(() -> new NotFoundException(NOT_FOUND_MESSAGE)));
  }

  private SupportConversationEntity lockOpen(Long id) {
    SupportConversationEntity conversation = lock(id);
    if (conversation.isClosed()) {
      throw new ConflictException(CLOSED_MESSAGE);
    }
    return conversation;
  }

  private SupportConversationEntity lockAssigned(AuthenticatedUser staff, Long id) {
    SupportConversationEntity conversation = lockOpen(id);
    assertAssigned(conversation, staff);
    return conversation;
  }

  private void assertAssigned(SupportConversationEntity conversation, AuthenticatedUser staff) {
    if (!conversation.isAssignedTo(staff.userId())) {
      throw new ForbiddenException("Chỉ nhân viên đang nhận cuộc trò chuyện mới thực hiện được thao tác này.");
    }
  }

  // PostgreSQL không lưu được ký tự NUL.
  private String normalizeBody(String rawBody) {
    String body = rawBody.replace("\u0000", "").strip();
    if (body.isEmpty()) {
      throw new BadRequestException("Nội dung tin nhắn không được để trống.");
    }
    return body;
  }

  private void writeAudit(
      UserAccountEntity actor,
      SupportConversationEntity conversation,
      String action,
      String description,
      OffsetDateTime createdAt
  ) {
    auditLogs.save(AuditLogEntity.create(actor, action, "support_conversation",
        conversation.getId().toString(), description + " #" + conversation.getId() + ".", createdAt));
  }

  private void notifyCustomer(SupportConversationEntity conversation, String kind) {
    pushAfterCommit(Set.of(conversation.getCustomer().getEmail()), conversation.getId(), kind);
  }

  // Có người nhận thì chỉ báo người đó; đang chờ thì báo cả nhóm hỗ trợ.
  private void notifyStaff(SupportConversationEntity conversation, String kind) {
    UserAccountEntity staff = conversation.getAssignedStaff();
    if (staff == null) {
      notifyAllStaff(conversation, kind);
    } else {
      pushAfterCommit(Set.of(staff.getEmail()), conversation.getId(), kind);
    }
  }

  private void notifyAllStaff(SupportConversationEntity conversation, String kind) {
    pushAfterCommit(
        new LinkedHashSet<>(conversations.findActiveEmailsByPermission(PermissionCode.BACKOFFICE_SUPPORT)),
        conversation.getId(), kind);
  }

  private void pushAfterCommit(Set<String> emails, Long conversationId, String kind) {
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
      @Override
      public void afterCommit() {
        emails.forEach(email -> streamService.pushSupportChat(email, conversationId, kind));
      }
    });
  }

  private List<SupportMessageResponse> findMessages(Long conversationId, long afterId) {
    return messages.findTop100ByConversationIdAndIdGreaterThanOrderById(conversationId, afterId).stream()
        .map(this::toMessageResponse)
        .toList();
  }

  private SupportMessageResponse toMessageResponse(SupportMessageEntity message) {
    return new SupportMessageResponse(message.getId(), message.getSenderType(), displayName(message.getSender()),
        message.getBody(), message.getCreatedAt(), message.getClientMessageId());
  }

  private CustomerConversationResponse toCustomerResponse(SupportConversationEntity conversation) {
    return new CustomerConversationResponse(
        conversation.getId(),
        conversation.getStatus(),
        displayName(conversation.getAssignedStaff()),
        conversation.getBookingCode(),
        conversation.getCreatedAt(),
        conversation.getClosedAt(),
        conversation.getClosedBy(),
        messages.countByConversationIdAndSenderTypeNotAndIdGreaterThan(conversation.getId(),
            SupportMessageEntity.SENDER_CUSTOMER, conversation.getCustomerLastReadId())
    );
  }

  private StaffConversationResponse toStaffResponse(SupportConversationEntity conversation, AuthenticatedUser staff) {
    return toStaffResponses(List.of(conversation), staff).getFirst();
  }

  private List<StaffConversationResponse> toStaffResponses(
      List<SupportConversationEntity> items,
      AuthenticatedUser staff
  ) {
    if (items.isEmpty()) {
      return List.of();
    }
    List<Long> ids = items.stream().map(SupportConversationEntity::getId).toList();
    Map<Long, String> lastBodies = messages.findLatestByConversationIds(ids).stream()
        .collect(Collectors.toMap(SupportMessageEntity::getConversationId, SupportMessageEntity::getBody));
    Map<Long, Long> unreadCounts = messages.countUnreadForStaff(ids).stream().collect(Collectors.toMap(
        SupportMessageRepository.UnreadCount::getConversationId, SupportMessageRepository.UnreadCount::getTotal));

    return items.stream().map(conversation -> {
      UserAccountEntity customer = conversation.getCustomer();
      UserAccountEntity assigned = conversation.getAssignedStaff();
      return new StaffConversationResponse(
          conversation.getId(),
          conversation.getStatus(),
          displayName(assigned),
          conversation.getBookingCode(),
          conversation.getCreatedAt(),
          conversation.getClosedAt(),
          conversation.getClosedBy(),
          unreadCounts.getOrDefault(conversation.getId(), 0L),
          displayName(customer),
          customer.getEmail(),
          preview(lastBodies.getOrDefault(conversation.getId(), "")),
          conversation.getLastMessageAt(),
          assigned == null ? null : assigned.getId(),
          conversation.isAssignedTo(staff.userId())
      );
    }).toList();
  }

  // Cắt theo ký tự hoàn chỉnh để không làm hỏng biểu tượng cảm xúc.
  private String preview(String body) {
    return body.codePointCount(0, body.length()) <= PREVIEW_LENGTH
        ? body
        : body.substring(0, body.offsetByCodePoints(0, PREVIEW_LENGTH)) + "…";
  }

  private String displayName(UserAccountEntity account) {
    return account == null ? null : DisplayNamePresentationSupport.present(account.getDisplayName());
  }
}
