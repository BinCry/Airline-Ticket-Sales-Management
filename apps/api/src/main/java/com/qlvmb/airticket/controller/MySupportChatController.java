package com.qlvmb.airticket.controller;

import com.qlvmb.airticket.domain.dto.CustomerConversationResponse;
import com.qlvmb.airticket.domain.dto.ReadSupportMessagesRequest;
import com.qlvmb.airticket.domain.dto.SendSupportMessageRequest;
import com.qlvmb.airticket.domain.dto.StartSupportChatRequest;
import com.qlvmb.airticket.domain.dto.SupportMessageResponse;
import com.qlvmb.airticket.security.AuthenticatedUser;
import com.qlvmb.airticket.security.PermissionCode;
import com.qlvmb.airticket.service.SupportChatService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

// Khách luôn được lấy từ phiên đăng nhập, không nhận mã khách hay mã cuộc trò chuyện từ yêu cầu.
@RestController
@RequestMapping("/api/me/support-chat")
@PreAuthorize("hasAuthority('" + PermissionCode.CUSTOMER_SELF_SERVICE + "')")
public class MySupportChatController {

  private final SupportChatService supportChatService;

  public MySupportChatController(SupportChatService supportChatService) {
    this.supportChatService = supportChatService;
  }

  @GetMapping
  public ResponseEntity<CustomerConversationResponse> getCurrent(@AuthenticationPrincipal AuthenticatedUser user) {
    return supportChatService.getCurrent(user)
        .map(ResponseEntity::ok)
        .orElseGet(() -> ResponseEntity.noContent().build());
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public CustomerConversationResponse start(
      @AuthenticationPrincipal AuthenticatedUser user,
      @Valid @RequestBody StartSupportChatRequest request
  ) {
    return supportChatService.start(user, request);
  }

  @GetMapping("/messages")
  public List<SupportMessageResponse> getMessages(
      @AuthenticationPrincipal AuthenticatedUser user,
      @RequestParam(defaultValue = "0") long afterId
  ) {
    return supportChatService.getCustomerMessages(user, afterId);
  }

  @PostMapping("/messages")
  public SupportMessageResponse sendMessage(
      @AuthenticationPrincipal AuthenticatedUser user,
      @Valid @RequestBody SendSupportMessageRequest request
  ) {
    return supportChatService.sendCustomerMessage(user, request);
  }

  @PostMapping("/read")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void markRead(
      @AuthenticationPrincipal AuthenticatedUser user,
      @Valid @RequestBody ReadSupportMessagesRequest request
  ) {
    supportChatService.markReadByCustomer(user, request.lastMessageId());
  }

  @PostMapping("/close")
  public CustomerConversationResponse close(@AuthenticationPrincipal AuthenticatedUser user) {
    return supportChatService.closeByCustomer(user);
  }
}
