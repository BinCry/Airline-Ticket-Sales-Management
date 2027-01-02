package com.qlvmb.airticket.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "support_message")
public class SupportMessageEntity {

  public static final String SENDER_CUSTOMER = "CUSTOMER";
  public static final String SENDER_STAFF = "STAFF";

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "conversation_id", nullable = false)
  private Long conversationId;

  @Column(name = "sender_type", nullable = false, length = 16)
  private String senderType;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "sender_user_id")
  private UserAccountEntity sender;

  @Column(nullable = false, length = 2000)
  private String body;

  @Column(name = "client_message_id")
  private UUID clientMessageId;

  @Column(name = "created_at", nullable = false)
  private OffsetDateTime createdAt;

  protected SupportMessageEntity() {
  }

  public static SupportMessageEntity create(
      Long conversationId,
      String senderType,
      UserAccountEntity sender,
      String body,
      UUID clientMessageId,
      OffsetDateTime createdAt
  ) {
    SupportMessageEntity message = new SupportMessageEntity();
    message.conversationId = conversationId;
    message.senderType = senderType;
    message.sender = sender;
    message.body = body;
    message.clientMessageId = clientMessageId;
    message.createdAt = createdAt;
    return message;
  }

  public Long getId() {
    return id;
  }

  public Long getConversationId() {
    return conversationId;
  }

  public String getSenderType() {
    return senderType;
  }

  public UserAccountEntity getSender() {
    return sender;
  }

  public String getBody() {
    return body;
  }

  public UUID getClientMessageId() {
    return clientMessageId;
  }

  public OffsetDateTime getCreatedAt() {
    return createdAt;
  }
}
