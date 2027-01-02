package com.qlvmb.airticket.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

import com.qlvmb.airticket.domain.dto.SendSupportMessageRequest;
import com.qlvmb.airticket.domain.dto.StartSupportChatRequest;
import com.qlvmb.airticket.domain.entity.AuditLogEntity;
import com.qlvmb.airticket.domain.entity.SupportConversationEntity;
import com.qlvmb.airticket.domain.entity.SupportMessageEntity;
import com.qlvmb.airticket.domain.entity.UserAccountEntity;
import com.qlvmb.airticket.exception.BadRequestException;
import com.qlvmb.airticket.exception.ConflictException;
import com.qlvmb.airticket.exception.ForbiddenException;
import com.qlvmb.airticket.exception.NotFoundException;
import com.qlvmb.airticket.exception.TooManyRequestsException;
import com.qlvmb.airticket.repository.AuditLogRepository;
import com.qlvmb.airticket.repository.SupportConversationRepository;
import com.qlvmb.airticket.repository.SupportMessageRepository;
import com.qlvmb.airticket.repository.UserAccountRepository;
import com.qlvmb.airticket.security.AuthenticatedUser;
import com.qlvmb.airticket.security.RequestRateLimiter;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.BeanUtils;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class SupportChatServiceTest {

  private static final AuthenticatedUser CUSTOMER = user(7L, "khach@example.test");
  private static final AuthenticatedUser LAN = user(21L, "lan@example.test");
  private static final AuthenticatedUser MINH = user(22L, "minh@example.test");

  private final SupportConversationRepository conversations = mock(SupportConversationRepository.class);
  private final SupportMessageRepository messages = mock(SupportMessageRepository.class);
  private final UserAccountRepository users = mock(UserAccountRepository.class);
  private final AuditLogRepository audits = mock(AuditLogRepository.class);
  private final BookingService bookings = mock(BookingService.class);
  private final RealtimeFlightStreamService stream = mock(RealtimeFlightStreamService.class);
  private final SupportChatService service = new SupportChatService(
      conversations, messages, users, audits, bookings, new RequestRateLimiter(), stream);
  private final UserAccountEntity customer = account(CUSTOMER);
  private final UserAccountEntity lan = account(LAN);
  private final UserAccountEntity minh = account(MINH);

  @BeforeEach
  void setUp() {
    TransactionSynchronizationManager.initSynchronization();
    when(users.getReferenceById(7L)).thenReturn(customer);
    when(users.getReferenceById(21L)).thenReturn(lan);
    when(users.getReferenceById(22L)).thenReturn(minh);
    when(conversations.findActiveEmailsByPermission(anyString()))
        .thenReturn(List.of("lan@example.test", "minh@example.test"));
    when(messages.save(any())).thenAnswer(call -> {
      ReflectionTestUtils.setField((Object) call.getArgument(0), "id", 100L);
      return call.getArgument(0);
    });
    when(conversations.saveAndFlush(any())).thenAnswer(call -> {
      ReflectionTestUtils.setField((Object) call.getArgument(0), "id", 5L);
      return call.getArgument(0);
    });
  }

  @AfterEach
  void tearDown() {
    TransactionSynchronizationManager.clearSynchronization();
  }

  @Test
  void claim_waitingConversation_assignsStaffAndWritesAudit() {
    SupportConversationEntity conversation = waiting();

    var response = service.claim(LAN, 5L, false);

    assertThat(response.status()).isEqualTo("ACTIVE");
    assertThat(response.assignedToMe()).isTrue();
    assertThat(conversation.getAssignedStaff()).isSameAs(lan);
    assertThat(auditActions()).containsExactly("support.chat.claim");
  }

  @Test
  void claim_sameStaffTwice_isIdempotentWithoutSecondAudit() {
    active(lan);

    assertThat(service.claim(LAN, 5L, false).assignedToMe()).isTrue();
    verifyNoInteractions(audits);
  }

  @Test
  void claim_conversationOfAnotherStaff_isRejectedUnlessTakeover() {
    SupportConversationEntity conversation = active(lan);

    assertThatThrownBy(() -> service.claim(MINH, 5L, false)).isInstanceOf(ConflictException.class)
        .hasMessageContaining("nhân viên khác");
    assertThat(conversation.getAssignedStaff()).isSameAs(lan);

    service.claim(MINH, 5L, true);
    assertThat(conversation.getAssignedStaff()).isSameAs(minh);
    assertThat(auditActions()).containsExactly("support.chat.takeover");
  }

  @Test
  void onlyAssignedStaffCanReplyReleaseCloseOrMarkRead() {
    SupportConversationEntity conversation = active(lan);

    assertThatThrownBy(() -> service.sendStaffMessage(MINH, 5L, message("Chào bạn")))
        .isInstanceOf(ForbiddenException.class);
    assertThatThrownBy(() -> service.release(MINH, 5L)).isInstanceOf(ForbiddenException.class);
    assertThatThrownBy(() -> service.closeByStaff(MINH, 5L)).isInstanceOf(ForbiddenException.class);
    assertThatThrownBy(() -> service.markReadByStaff(MINH, 5L, 1L)).isInstanceOf(ForbiddenException.class);

    assertThat(conversation.getStatus()).isEqualTo("ACTIVE");
    verify(messages, never()).save(any());
    verifyNoInteractions(audits);
  }

  @Test
  void release_returnsConversationToQueue() {
    SupportConversationEntity conversation = active(lan);

    assertThat(service.release(LAN, 5L).status()).isEqualTo("WAITING");
    assertThat(conversation.getAssignedStaff()).isNull();
    assertThat(auditActions()).containsExactly("support.chat.release");
  }

  @Test
  void closedConversation_rejectsEveryChange() {
    SupportConversationEntity conversation = active(lan);
    service.closeByStaff(LAN, 5L);
    assertThat(conversation.getClosedBy()).isEqualTo("STAFF");

    assertThatThrownBy(() -> service.sendStaffMessage(LAN, 5L, message("Còn đó không")))
        .isInstanceOf(ConflictException.class);
    assertThatThrownBy(() -> service.sendCustomerMessage(CUSTOMER, message("Còn đó không")))
        .isInstanceOf(ConflictException.class);
    assertThatThrownBy(() -> service.claim(MINH, 5L, true)).isInstanceOf(ConflictException.class);
    assertThatThrownBy(() -> service.release(LAN, 5L)).isInstanceOf(ConflictException.class);
    verify(messages, never()).save(any());
  }

  @Test
  void sendCustomerMessage_sameClientId_returnsSavedMessageWithoutUsingQuota() {
    SupportConversationEntity conversation = active(lan);
    SendSupportMessageRequest request = message("Tôi muốn đổi vé");
    SupportMessageEntity saved = SupportMessageEntity.create(5L, "CUSTOMER", customer,
        "Tôi muốn đổi vé", request.clientMessageId(), OffsetDateTime.now());
    ReflectionTestUtils.setField(saved, "id", 90L);
    when(messages.findByConversationIdAndClientMessageId(5L, request.clientMessageId()))
        .thenReturn(Optional.of(saved));

    for (int i = 0; i < 25; i++) {
      assertThat(service.sendCustomerMessage(CUSTOMER, request).id()).isEqualTo(90L);
    }
    verify(messages, never()).save(any());

    // Mã đã dùng bởi người khác trong cuộc này thì không được trả tin của họ.
    assertThatThrownBy(() -> service.sendStaffMessage(LAN, 5L, request)).isInstanceOf(ConflictException.class);
    assertThat(conversation.getStatus()).isEqualTo("ACTIVE");
  }

  @Test
  void sendCustomerMessage_limitsTwentyMessagesPerMinute() {
    active(lan);
    for (int i = 0; i < 20; i++) {
      service.sendCustomerMessage(CUSTOMER, message("Tin " + i));
    }
    assertThatThrownBy(() -> service.sendCustomerMessage(CUSTOMER, message("Tin 21")))
        .isInstanceOf(TooManyRequestsException.class);
  }

  @Test
  void start_checksBookingOwnershipBeforeCreating() {
    doThrow(new NotFoundException("Không tìm thấy booking.")).when(bookings)
        .assertOwnedByAuthenticatedUser("ABC123", CUSTOMER);

    assertThatThrownBy(() -> service.start(CUSTOMER,
        new StartSupportChatRequest("Giúp tôi", "abc123", UUID.randomUUID())))
        .isInstanceOf(NotFoundException.class);
    verify(conversations, never()).saveAndFlush(any());
  }

  @Test
  void start_rejectsSecondOpenConversationButAcceptsRetry() {
    waiting();
    UUID firstId = UUID.randomUUID();
    SupportMessageEntity first = SupportMessageEntity.create(5L, "CUSTOMER", customer, "Giúp tôi",
        firstId, OffsetDateTime.now());
    when(messages.findByConversationIdAndClientMessageId(5L, firstId)).thenReturn(Optional.of(first));

    assertThat(service.start(CUSTOMER, new StartSupportChatRequest("Giúp tôi", null, firstId)).id()).isEqualTo(5L);
    assertThatThrownBy(() -> service.start(CUSTOMER,
        new StartSupportChatRequest("Cuộc khác", null, UUID.randomUUID())))
        .isInstanceOf(ConflictException.class);
    verify(conversations, never()).saveAndFlush(any());
  }

  @Test
  void start_limitsFiveConversationsPerHour() {
    for (int i = 0; i < 5; i++) {
      service.start(CUSTOMER, new StartSupportChatRequest("Lần " + i, null, UUID.randomUUID()));
    }
    assertThatThrownBy(() -> service.start(CUSTOMER,
        new StartSupportChatRequest("Lần 6", null, UUID.randomUUID())))
        .isInstanceOf(TooManyRequestsException.class);
  }

  @Test
  void message_removesNullCharactersAndRejectsInvisibleText() {
    active(lan);

    assertThat(service.sendCustomerMessage(CUSTOMER, message("  Xin\u0000 chào  ")).body()).isEqualTo("Xin chào");
    assertThatThrownBy(() -> service.sendCustomerMessage(CUSTOMER, message("\u0000")))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void customerMessage_notifiesAssignedStaffOnlyAfterCommit() {
    active(lan);

    service.sendCustomerMessage(CUSTOMER, message("Xin chào"));
    verifyNoInteractions(stream);

    commit();
    verify(stream).pushSupportChat("lan@example.test", 5L, "MESSAGE");
    verify(stream).pushSupportChat("khach@example.test", 5L, "UPDATE");
    verifyNoMoreInteractions(stream);
  }

  @Test
  void customerMessageInQueue_notifiesAllSupportStaff() {
    waiting();

    service.sendCustomerMessage(CUSTOMER, message("Có ai không"));
    commit();

    verify(stream).pushSupportChat("lan@example.test", 5L, "MESSAGE");
    verify(stream).pushSupportChat("minh@example.test", 5L, "MESSAGE");
  }

  @Test
  void staffMessage_notifiesCustomer() {
    active(lan);

    service.sendStaffMessage(LAN, 5L, message("Mình giúp gì được ạ"));
    commit();

    verify(stream).pushSupportChat("khach@example.test", 5L, "MESSAGE");
    verify(stream, never()).pushSupportChat(eq("minh@example.test"), anyLong(), anyString());
  }

  private SupportConversationEntity waiting() {
    SupportConversationEntity conversation =
        SupportConversationEntity.open(customer, null, OffsetDateTime.now());
    ReflectionTestUtils.setField(conversation, "id", 5L);
    when(conversations.findLatestIdByCustomer(7L)).thenReturn(Optional.of(5L));
    when(conversations.findById(5L)).thenReturn(Optional.of(conversation));
    when(conversations.lockById(5L)).thenReturn(Optional.of(conversation));
    return conversation;
  }

  private SupportConversationEntity active(UserAccountEntity staff) {
    SupportConversationEntity conversation = waiting();
    conversation.assignTo(staff, OffsetDateTime.now());
    return conversation;
  }

  private List<String> auditActions() {
    ArgumentCaptor<AuditLogEntity> captor = ArgumentCaptor.forClass(AuditLogEntity.class);
    verify(audits).save(captor.capture());
    return captor.getAllValues().stream().map(AuditLogEntity::getAction).toList();
  }

  private static void commit() {
    List.copyOf(TransactionSynchronizationManager.getSynchronizations())
        .forEach(TransactionSynchronization::afterCommit);
  }

  private static SendSupportMessageRequest message(String body) {
    return new SendSupportMessageRequest(body, UUID.randomUUID());
  }

  private static AuthenticatedUser user(Long id, String email) {
    return new AuthenticatedUser(id, email, email, List.of(), List.of());
  }

  private static UserAccountEntity account(AuthenticatedUser user) {
    UserAccountEntity account = BeanUtils.instantiateClass(UserAccountEntity.class);
    ReflectionTestUtils.setField(account, "id", user.userId());
    ReflectionTestUtils.setField(account, "email", user.email());
    ReflectionTestUtils.setField(account, "displayName", user.displayName());
    return account;
  }
}
