package com.qlvmb.airticket.domain.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record SendSupportMessageRequest(
    @NotBlank(message = "Nội dung tin nhắn không được để trống.")
    @Size(max = 2000, message = "Tin nhắn không được vượt quá 2000 ký tự.")
    String body,
    @NotNull(message = "Thiếu mã chống gửi trùng.")
    UUID clientMessageId
) {
}
