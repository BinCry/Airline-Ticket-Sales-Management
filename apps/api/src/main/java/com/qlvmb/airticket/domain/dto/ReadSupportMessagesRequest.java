package com.qlvmb.airticket.domain.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

public record ReadSupportMessagesRequest(
    @NotNull(message = "Thiếu tin nhắn đã đọc.")
    @PositiveOrZero(message = "Tin nhắn đã đọc không hợp lệ.")
    Long lastMessageId
) {
}
