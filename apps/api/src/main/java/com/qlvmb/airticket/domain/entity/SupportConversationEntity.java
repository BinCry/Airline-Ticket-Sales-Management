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
import jakarta.persistence.Version;
import java.time.OffsetDateTime;

@Entity
@Table(name = "support_conversation")
public class SupportConversationEntity {

  public static final String STATUS_WAITING = "WAITING";
  public static final String STATUS_ACTIVE = "ACTIVE";
  public static final String STATUS_CLOSED = "CLOSED";
  public static final String CLOSED_BY_CUSTOMER = "CUSTOMER";
  public static final String CLOSED_BY_STAFF = "STAFF";
  public static final String CLOSED_BY_SYSTEM = "SYSTEM";

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @ManyToOne(fetch = FetchType.LAZY, optional = false)
  @JoinColumn(name = "customer_user_id", nullable = false)
  private UserAccountEntity customer;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "assigned_staff_user_id")
  private UserAccountEntity assignedStaff;

  @Column(nullable = false, length = 16)
  private String status;

  @Column(name = "booking_code", length = 6)
  private String bookingCode;

  @Column(name = "created_at", nullable = false)
  private OffsetDateTime createdAt;

  @Column(name = "last_message_at", nullable = false)
  private OffsetDateTime lastMessageAt;

  @Column(name = "claimed_at")
  private OffsetDateTime claimedAt;

  @Column(name = "closed_at")
  private OffsetDateTime closedAt;

  @Column(name = "closed_by", length = 16)
  private String closedBy;

  @Column(name = "customer_last_read_id", nullable = false)
  private long customerLastReadId;

  @Column(name = "staff_last_read_id", nullable = false)
  private long staffLastReadId;

  @Version
  @Column(nullable = false)
  private long version;

  protected SupportConversationEntity() {
  }

  public static SupportConversationEntity open(
      UserAccountEntity customer,
      String bookingCode,
      OffsetDateTime createdAt
  ) {
    SupportConversationEntity conversation = new SupportConversationEntity();
    conversation.customer = customer;
    conversation.bookingCode = bookingCode;
    conversation.status = STATUS_WAITING;
    conversation.createdAt = createdAt;
    conversation.lastMessageAt = createdAt;
    return conversation;
  }

  public void assignTo(UserAccountEntity staff, OffsetDateTime claimedAt) {
    this.assignedStaff = staff;
    this.claimedAt = claimedAt;
    this.status = STATUS_ACTIVE;
  }

  public void returnToQueue() {
    this.assignedStaff = null;
    this.claimedAt = null;
    this.status = STATUS_WAITING;
  }

  public void close(String closedBy, OffsetDateTime closedAt) {
    this.status = STATUS_CLOSED;
    this.closedBy = closedBy;
    this.closedAt = closedAt;
  }

  public void touch(OffsetDateTime messageAt) {
    this.lastMessageAt = messageAt;
  }

  // Mốc đã đọc chỉ tiến, vì yêu cầu cũ có thể tới sau.
  public void markReadByCustomer(long messageId) {
    this.customerLastReadId = Math.max(customerLastReadId, messageId);
  }

  public void markReadByStaff(long messageId) {
    this.staffLastReadId = Math.max(staffLastReadId, messageId);
  }

  public boolean isClosed() {
    return STATUS_CLOSED.equals(status);
  }

  public boolean isAssignedTo(Long staffId) {
    return assignedStaff != null && assignedStaff.getId().equals(staffId);
  }

  public Long getId() {
    return id;
  }

  public UserAccountEntity getCustomer() {
    return customer;
  }

  public UserAccountEntity getAssignedStaff() {
    return assignedStaff;
  }

  public String getStatus() {
    return status;
  }

  public String getBookingCode() {
    return bookingCode;
  }

  public OffsetDateTime getCreatedAt() {
    return createdAt;
  }

  public OffsetDateTime getLastMessageAt() {
    return lastMessageAt;
  }

  public OffsetDateTime getClosedAt() {
    return closedAt;
  }

  public String getClosedBy() {
    return closedBy;
  }

  public long getCustomerLastReadId() {
    return customerLastReadId;
  }

  public long getStaffLastReadId() {
    return staffLastReadId;
  }
}
