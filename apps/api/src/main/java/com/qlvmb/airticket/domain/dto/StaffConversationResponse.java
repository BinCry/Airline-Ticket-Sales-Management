package com.qlvmb.airticket.domain.dto;

import java.time.OffsetDateTime;

public record StaffConversationResponse(
    Long id,
    String status,
    String staffName,
    String bookingCode,
    OffsetDateTime createdAt,
    OffsetDateTime closedAt,
    String closedBy,
    long unreadCount,
    String customerName,
    String customerEmail,
    String lastMessagePreview,
    OffsetDateTime lastMessageAt,
    Long assignedStaffId,
    boolean assignedToMe
) {
}
