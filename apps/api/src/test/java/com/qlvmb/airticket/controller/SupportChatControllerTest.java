package com.qlvmb.airticket.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.qlvmb.airticket.config.SecurityConfig;
import com.qlvmb.airticket.domain.dto.CustomerConversationResponse;
import com.qlvmb.airticket.domain.dto.StaffConversationPageResponse;
import com.qlvmb.airticket.domain.entity.PermissionEntity;
import com.qlvmb.airticket.domain.entity.RoleEntity;
import com.qlvmb.airticket.domain.entity.UserAccountEntity;
import com.qlvmb.airticket.exception.ForbiddenException;
import com.qlvmb.airticket.repository.UserAccountRepository;
import com.qlvmb.airticket.security.JwtAuthenticationFilter;
import com.qlvmb.airticket.security.JwtTokenService;
import com.qlvmb.airticket.security.PermissionCode;
import com.qlvmb.airticket.service.SupportChatService;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@WebMvcTest(controllers = {MySupportChatController.class, BackofficeSupportChatController.class})
@Import({SecurityConfig.class, JwtAuthenticationFilter.class, JwtTokenService.class})
class SupportChatControllerTest {

  private static final String CUSTOMER_PATH = "/api/me/support-chat";
  private static final String STAFF_PATH = "/api/backoffice/support/conversations";
  private static final String CLIENT_ID = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JwtTokenService jwt;
  @MockitoBean SupportChatService service;
  @MockitoBean UserAccountRepository users;

  @Test
  void guestCannotUseAnyChatApi() throws Exception {
    for (String path : List.of(CUSTOMER_PATH, CUSTOMER_PATH + "/messages", STAFF_PATH, STAFF_PATH + "/5/messages")) {
      mvc.perform(get(path)).andExpect(status().isUnauthorized());
    }
    verifyNoInteractions(service);
  }

  @Test
  void customerCannotUseStaffApi() throws Exception {
    String token = token(PermissionCode.CUSTOMER_SELF_SERVICE);
    for (MockHttpServletRequestBuilder request : List.of(
        get(STAFF_PATH), get(STAFF_PATH + "/5"), get(STAFF_PATH + "/5/messages"),
        post(STAFF_PATH + "/5/claim"), post(STAFF_PATH + "/5/release"), post(STAFF_PATH + "/5/close"),
        post(STAFF_PATH + "/5/messages"), post(STAFF_PATH + "/5/read"))) {
      mvc.perform(json(request, token, "{}")).andExpect(status().isForbidden());
    }
    verifyNoInteractions(service);
  }

  @Test
  void staffWithoutCustomerPermissionCannotUseCustomerApi() throws Exception {
    String token = token(PermissionCode.BACKOFFICE_SUPPORT);
    mvc.perform(get(CUSTOMER_PATH).header("Authorization", token)).andExpect(status().isForbidden());
    mvc.perform(json(post(CUSTOMER_PATH + "/messages"), token, messageBody("Xin chào")))
        .andExpect(status().isForbidden());
    verifyNoInteractions(service);
  }

  @Test
  void customerWithoutConversationGetsNoContentThenCanStart() throws Exception {
    String token = token(PermissionCode.CUSTOMER_SELF_SERVICE);
    when(service.getCurrent(any())).thenReturn(Optional.empty());
    when(service.start(any(), any())).thenReturn(new CustomerConversationResponse(
        5L, "WAITING", null, null, OffsetDateTime.now(), null, null, 0));

    mvc.perform(get(CUSTOMER_PATH).header("Authorization", token)).andExpect(status().isNoContent());
    mvc.perform(json(post(CUSTOMER_PATH), token, startBody("Giúp tôi", "null")))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.id").value(5))
        .andExpect(jsonPath("$.status").value("WAITING"));
  }

  @Test
  void invalidInputIsRejectedBeforeReachingService() throws Exception {
    String token = token(PermissionCode.CUSTOMER_SELF_SERVICE);
    for (String body : List.of(
        startBody("  ", "null"),
        startBody("x".repeat(2001), "null"),
        startBody("Giúp tôi", "\"ABC12\""),
        "{\"message\":\"Giúp tôi\"}",
        "{\"message\":\"Giúp tôi\",\"clientMessageId\":\"khong-phai-uuid\"}")) {
      mvc.perform(json(post(CUSTOMER_PATH), token, body)).andExpect(status().isBadRequest());
    }
    mvc.perform(json(post(CUSTOMER_PATH + "/messages"), token, messageBody(""))).andExpect(status().isBadRequest());
    mvc.perform(json(post(CUSTOMER_PATH + "/read"), token, "{}")).andExpect(status().isBadRequest());
    verifyNoInteractions(service);
  }

  @Test
  void staffListUsesDefaultsAndForbiddenReasonIsShown() throws Exception {
    String token = token(PermissionCode.BACKOFFICE_SUPPORT);
    when(service.getStaffConversations(any(), eq("waiting"), eq(0)))
        .thenReturn(new StaffConversationPageResponse(List.of(), 0, 0, 0, 2, 1));
    when(service.release(any(), eq(5L))).thenThrow(new ForbiddenException("Không phải người đang nhận."));

    mvc.perform(get(STAFF_PATH).header("Authorization", token)).andExpect(status().isOk())
        .andExpect(jsonPath("$.waitingCount").value(2)).andExpect(jsonPath("$.mineCount").value(1));
    mvc.perform(json(post(STAFF_PATH + "/5/release"), token, "")).andExpect(status().isForbidden())
        .andExpect(jsonPath("$.message").value("Không phải người đang nhận."));
  }

  @Test
  void claimWithoutTakeoverNeverTakesOver() throws Exception {
    String token = token(PermissionCode.BACKOFFICE_SUPPORT);
    mvc.perform(json(post(STAFF_PATH + "/5/claim"), token, "{}")).andExpect(status().isOk());
    verify(service).claim(any(), eq(5L), eq(false));
  }

  private static MockHttpServletRequestBuilder json(
      MockHttpServletRequestBuilder request, String token, String body) {
    return request.header("Authorization", token).contentType(MediaType.APPLICATION_JSON).content(body);
  }

  private static String startBody(String message, String bookingCode) {
    return "{\"message\":\"" + message + "\",\"bookingCode\":" + bookingCode
        + ",\"clientMessageId\":\"" + CLIENT_ID + "\"}";
  }

  private static String messageBody(String body) {
    return "{\"body\":\"" + body + "\",\"clientMessageId\":\"" + CLIENT_ID + "\"}";
  }

  private String token(String permissionCode) {
    UserAccountEntity user = BeanUtils.instantiateClass(UserAccountEntity.class);
    ReflectionTestUtils.setField(user, "id", 1L);
    ReflectionTestUtils.setField(user, "email", "test@example.test");
    ReflectionTestUtils.setField(user, "displayName", "Người thử");
    ReflectionTestUtils.setField(user, "status", "active");
    PermissionEntity permission = BeanUtils.instantiateClass(PermissionEntity.class);
    ReflectionTestUtils.setField(permission, "code", permissionCode);
    RoleEntity role = BeanUtils.instantiateClass(RoleEntity.class);
    ReflectionTestUtils.setField(role, "code", "thu");
    ReflectionTestUtils.setField(role, "permissions", new LinkedHashSet<>(List.of(permission)));
    ReflectionTestUtils.setField(user, "roles", new LinkedHashSet<>(List.of(role)));
    when(users.findOneWithRolesById(1L)).thenReturn(Optional.of(user));
    return "Bearer " + jwt.issueTokenPair(user, "chat-test").accessToken();
  }
}
