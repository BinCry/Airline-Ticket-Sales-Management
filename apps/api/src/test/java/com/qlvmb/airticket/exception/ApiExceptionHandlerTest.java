package com.qlvmb.airticket.exception;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.ExceptionHandlerMethodResolver;

class ApiExceptionHandlerTest {

  @Test
  void closedStream_isNotReportedAsUnexpectedError() {
    var method = new ExceptionHandlerMethodResolver(ApiExceptionHandler.class)
        .resolveMethod(new AsyncRequestNotUsableException("đã đóng"));

    assertThat(method).isNotNull();
    assertThat(method.getReturnType()).isEqualTo(void.class);
  }
}
