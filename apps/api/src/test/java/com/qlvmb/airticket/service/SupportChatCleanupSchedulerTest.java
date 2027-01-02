package com.qlvmb.airticket.service;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import org.junit.jupiter.api.Test;

class SupportChatCleanupSchedulerTest {

  @Test
  void oneFailureDoesNotStopTheRest() {
    SupportChatService service = mock(SupportChatService.class);
    when(service.findIdleConversationIds(any())).thenReturn(List.of(1L, 2L));
    doThrow(new IllegalStateException("lỗi thử")).when(service).closeIdle(eq(1L), any());

    new SupportChatCleanupScheduler(service).closeIdleConversations();

    verify(service).closeIdle(eq(2L), any());
  }
}
