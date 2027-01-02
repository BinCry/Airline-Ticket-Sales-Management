package com.qlvmb.airticket.domain.dto;

import java.time.OffsetDateTime;

// Khách chỉ thấy tên nhân viên, không thấy email hay mã tài khoản.
public record CustomerConversationResponse(
    Long id,
    String status,
    String staffName,
    String bookingCode,
    OffsetDateTime createdAt,
    OffsetDateTime closedAt,
    String closedBy,
    long unreadCount
) {
}
