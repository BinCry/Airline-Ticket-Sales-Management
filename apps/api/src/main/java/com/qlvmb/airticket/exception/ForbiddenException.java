package com.qlvmb.airticket.exception;

import org.springframework.http.HttpStatus;

// Lỗi 403 kèm lý do cụ thể, khi tài khoản có quyền vào khu vực nhưng không được làm thao tác này.
public class ForbiddenException extends ApiException {

  public ForbiddenException(String message) {
    super(HttpStatus.FORBIDDEN, message);
  }
}
