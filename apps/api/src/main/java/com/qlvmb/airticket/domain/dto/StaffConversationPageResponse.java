package com.qlvmb.airticket.domain.dto;

import java.util.List;

public record StaffConversationPageResponse(
    List<StaffConversationResponse> items,
    int page,
    int totalPages,
    long totalItems,
    long waitingCount,
    long mineCount
) {
}
