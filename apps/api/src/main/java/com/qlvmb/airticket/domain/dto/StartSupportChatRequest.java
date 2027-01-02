package com.qlvmb.airticket.domain.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record StartSupportChatRequest(
    @NotBlank(message = "Nội dung tin nhắn không được để trống.")
    @Size(max = 2000, message = "Tin nhắn không được vượt quá 2000 ký tự.")
    String message,
    @Pattern(regexp = "^[A-Za-z0-9]{6}$", message = "Mã đặt chỗ phải gồm đúng 6 chữ hoặc số.")
    String bookingCode,
    @NotNull(message = "Thiếu mã chống gửi trùng.")
    UUID clientMessageId
) {
}
