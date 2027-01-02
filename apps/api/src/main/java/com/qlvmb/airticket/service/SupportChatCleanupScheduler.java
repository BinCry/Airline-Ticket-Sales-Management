package com.qlvmb.airticket.service;

import java.time.Duration;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

// Đóng các cuộc trò chuyện không có tin mới trong 24 giờ để hàng chờ không dồn lại.
@Component
public class SupportChatCleanupScheduler {

  private static final Logger LOGGER = LoggerFactory.getLogger(SupportChatCleanupScheduler.class);
  private static final Duration IDLE_LIMIT = Duration.ofHours(24);

  private final SupportChatService supportChatService;

  public SupportChatCleanupScheduler(SupportChatService supportChatService) {
    this.supportChatService = supportChatService;
  }

  @Scheduled(cron = "0 10 * * * *", zone = "Asia/Ho_Chi_Minh")
  public void closeIdleConversations() {
    OffsetDateTime cutoff = OffsetDateTime.now().minus(IDLE_LIMIT);
    for (Long id : supportChatService.findIdleConversationIds(cutoff)) {
      try {
        supportChatService.closeIdle(id, cutoff);
      } catch (RuntimeException exception) {
        LOGGER.warn("Chưa đóng được cuộc trò chuyện {}: {}.", id, exception.getClass().getSimpleName());
      }
    }
  }
}
