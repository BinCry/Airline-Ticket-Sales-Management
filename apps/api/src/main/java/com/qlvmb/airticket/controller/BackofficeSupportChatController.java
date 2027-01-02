package com.qlvmb.airticket.controller;

import com.qlvmb.airticket.domain.dto.ClaimSupportConversationRequest;
import com.qlvmb.airticket.domain.dto.ReadSupportMessagesRequest;
import com.qlvmb.airticket.domain.dto.SendSupportMessageRequest;
import com.qlvmb.airticket.domain.dto.StaffConversationPageResponse;
import com.qlvmb.airticket.domain.dto.StaffConversationResponse;
import com.qlvmb.airticket.domain.dto.SupportMessageResponse;
import com.qlvmb.airticket.security.AuthenticatedUser;
import com.qlvmb.airticket.security.PermissionCode;
import com.qlvmb.airticket.service.SupportChatService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/backoffice/support/conversations")
@PreAuthorize("hasAuthority('" + PermissionCode.BACKOFFICE_SUPPORT + "')")
public class BackofficeSupportChatController {

  private final SupportChatService supportChatService;

  public BackofficeSupportChatController(SupportChatService supportChatService) {
    this.supportChatService = supportChatService;
  }

  @GetMapping
  public StaffConversationPageResponse getConversations(
      @AuthenticationPrincipal AuthenticatedUser user,
      @RequestParam(defaultValue = "waiting") String view,
      @RequestParam(defaultValue = "0") int page
  ) {
    return supportChatService.getStaffConversations(user, view, page);
  }

  @GetMapping("/{id}")
  public StaffConversationResponse getConversation(
      @AuthenticationPrincipal AuthenticatedUser user,
      @PathVariable Long id
  ) {
    return supportChatService.getStaffConversation(user, id);
  }

  @GetMapping("/{id}/messages")
  public List<SupportMessageResponse> getMessages(
      @PathVariable Long id,
      @RequestParam(defaultValue = "0") long afterId
  ) {
    return supportChatService.getStaffMessages(id, afterId);
  }

  @PostMapping("/{id}/claim")
  public StaffConversationResponse claim(
      @AuthenticationPrincipal AuthenticatedUser user,
      @PathVariable Long id,
      @RequestBody ClaimSupportConversationRequest request
  ) {
    return supportChatService.claim(user, id, request.takeover());
  }

  @PostMapping("/{id}/release")
  public StaffConversationResponse release(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable Long id) {
    return supportChatService.release(user, id);
  }

  @PostMapping("/{id}/close")
  public StaffConversationResponse close(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable Long id) {
    return supportChatService.closeByStaff(user, id);
  }

  @PostMapping("/{id}/messages")
  public SupportMessageResponse sendMessage(
      @AuthenticationPrincipal AuthenticatedUser user,
      @PathVariable Long id,
      @Valid @RequestBody SendSupportMessageRequest request
  ) {
    return supportChatService.sendStaffMessage(user, id, request);
  }

  @PostMapping("/{id}/read")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void markRead(
      @AuthenticationPrincipal AuthenticatedUser user,
      @PathVariable Long id,
      @Valid @RequestBody ReadSupportMessagesRequest request
  ) {
    supportChatService.markReadByStaff(user, id, request.lastMessageId());
  }
}
