package com.qlvmb.airticket.domain.dto;

import java.time.OffsetDateTime;
import java.util.UUID;

public record SupportMessageResponse(
    Long id,
    String senderType,
    String senderName,
    String body,
    OffsetDateTime createdAt,
    UUID clientMessageId
) {
}
