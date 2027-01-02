package com.qlvmb.airticket.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.qlvmb.airticket.domain.dto.SendSupportMessageRequest;
import com.qlvmb.airticket.domain.dto.StartSupportChatRequest;
import com.qlvmb.airticket.domain.dto.SupportMessageResponse;
import com.qlvmb.airticket.domain.entity.BookingEntity;
import com.qlvmb.airticket.exception.ConflictException;
import com.qlvmb.airticket.exception.NotFoundException;
import com.qlvmb.airticket.repository.BookingRepository;
import com.qlvmb.airticket.security.AuthenticatedUser;
import com.qlvmb.airticket.security.RequestRateLimiter;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

// Chạy trên PostgreSQL tạm trong schema riêng. Không bao giờ trỏ LOYALTY_TEST_DB_URL vào máy chủ thật.
@EnabledIfEnvironmentVariable(named = "LOYALTY_TEST_DB_URL", matches = ".+")
@SpringBootTest(classes = SupportChatPostgresIntegrationTest.TestConfiguration.class,
    webEnvironment = SpringBootTest.WebEnvironment.NONE)
class SupportChatPostgresIntegrationTest {

  private static final String SCHEMA = "support_chat_" + UUID.randomUUID().toString().replace("-", "");

  @Configuration
  @EnableAutoConfiguration
  @EntityScan(basePackageClasses = BookingEntity.class)
  @EnableJpaRepositories(basePackageClasses = BookingRepository.class)
  @Import({SupportChatService.class, RequestRateLimiter.class})
  static class TestConfiguration {
  }

  @DynamicPropertySource
  static void database(DynamicPropertyRegistry properties) {
    properties.add("spring.datasource.url", () -> System.getenv("LOYALTY_TEST_DB_URL"));
    properties.add("spring.datasource.username", SupportChatPostgresIntegrationTest::dbUser);
    properties.add("spring.datasource.password", SupportChatPostgresIntegrationTest::dbPassword);
    properties.add("spring.flyway.schemas", () -> SCHEMA);
    properties.add("spring.jpa.properties.hibernate.default_schema", () -> SCHEMA);
    properties.add("spring.datasource.hikari.connection-init-sql", () -> "set search_path to " + SCHEMA);
  }

  @AfterAll
  static void dropSchema() {
    new JdbcTemplate(new DriverManagerDataSource(System.getenv("LOYALTY_TEST_DB_URL"), dbUser(), dbPassword()))
        .execute("drop schema if exists " + SCHEMA + " cascade");
  }

  @Autowired SupportChatService service;
  @Autowired JdbcTemplate jdbc;
  @MockitoBean BookingService bookings;
  @MockitoBean RealtimeFlightStreamService stream;

  @Test
  void twoStaffClaimingAtOnce_onlyOneWins() throws Exception {
    AuthenticatedUser customer = user("customer");
    AuthenticatedUser lan = user("customer_support");
    AuthenticatedUser minh = user("customer_support");
    Long id = start(customer, "Giúp tôi");

    List<Object> results = race(List.of(() -> service.claim(lan, id, false), () -> service.claim(minh, id, false)));

    assertThat(results).filteredOn(ConflictException.class::isInstance).hasSize(1);
    assertThat(jdbc.queryForObject("select count(*) from audit_log where action='support.chat.claim' and target_id=?",
        Long.class, id.toString())).isEqualTo(1);
  }

  @Test
  void startingTwiceAtOnce_createsOneConversation() throws Exception {
    AuthenticatedUser customer = user("customer");

    List<Object> results = race(List.of(() -> start(customer, "Một"), () -> start(customer, "Hai")));

    assertThat(results).filteredOn(ConflictException.class::isInstance).hasSize(1);
    assertThat(jdbc.queryForObject("select count(*) from support_conversation where customer_user_id=?",
        Long.class, customer.userId())).isEqualTo(1);
  }

  // Vừa gửi vừa đọc tiếp theo afterId: không khóa thì tin xong muộn có mã nhỏ hơn sẽ bị bỏ sót.
  @Test
  void readingWhileManyMessagesArrive_missesNone() throws Exception {
    AuthenticatedUser customer = user("customer");
    AuthenticatedUser staff = user("customer_support");
    Long id = start(customer, "Bắt đầu");
    service.claim(staff, id, false);

    List<Callable<Object>> jobs = new ArrayList<>();
    for (int i = 0; i < 12; i++) {
      boolean fromStaff = i % 2 == 0;
      SendSupportMessageRequest request = new SendSupportMessageRequest("Tin " + i, UUID.randomUUID());
      jobs.add(() -> fromStaff ? service.sendStaffMessage(staff, id, request)
          : service.sendCustomerMessage(customer, request));
    }
    List<Long> seen = new ArrayList<>();
    jobs.add(() -> {
      long deadline = System.currentTimeMillis() + 10_000;
      while (seen.size() < 13 && System.currentTimeMillis() < deadline) {
        service.getCustomerMessages(customer, seen.isEmpty() ? 0 : seen.getLast())
            .forEach(message -> seen.add(message.id()));
      }
      return "xong";
    });

    assertThat(race(jobs)).noneMatch(Throwable.class::isInstance);
    assertThat(seen).hasSize(13).doesNotHaveDuplicates().isSorted();
  }

  @Test
  void resendingSameMessageAtOnce_savesItOnce() throws Exception {
    AuthenticatedUser customer = user("customer");
    Long id = start(customer, "Bắt đầu");
    SendSupportMessageRequest request = new SendSupportMessageRequest("Gửi lại", UUID.randomUUID());

    List<Object> results = race(List.of(
        () -> service.sendCustomerMessage(customer, request), () -> service.sendCustomerMessage(customer, request)));

    assertThat(results).allMatch(SupportMessageResponse.class::isInstance);
    assertThat(jdbc.queryForObject("select count(*) from support_message where conversation_id=?",
        Long.class, id)).isEqualTo(2);
  }

  @Test
  void customersNeverSeeEachOther() {
    AuthenticatedUser first = user("customer");
    AuthenticatedUser second = user("customer");
    start(first, "Chuyện riêng của khách A");

    assertThat(service.getCurrent(second)).isEmpty();
    assertThat(service.getCustomerMessages(second, 0)).isEmpty();
    assertThatThrownBy(() -> service.sendCustomerMessage(second,
        new SendSupportMessageRequest("Xin chào", UUID.randomUUID()))).isInstanceOf(NotFoundException.class);

    start(second, "Chuyện của khách B");
    assertThat(service.getCustomerMessages(second, 0)).extracting(SupportMessageResponse::body)
        .containsExactly("Chuyện của khách B");
  }

  @Test
  void listShowsCountsPreviewAndUnreadForBothSides() {
    AuthenticatedUser customer = user("customer");
    AuthenticatedUser staff = user("customer_support");
    Long id = start(customer, "Câu đầu");
    service.sendCustomerMessage(customer, new SendSupportMessageRequest("Câu cuối", UUID.randomUUID()));

    var waiting = service.getStaffConversations(staff, "waiting", 0);
    assertThat(waiting.waitingCount()).isGreaterThanOrEqualTo(1);
    assertThat(waiting.items()).filteredOn(item -> item.id().equals(id)).singleElement().satisfies(item -> {
      assertThat(item.lastMessagePreview()).isEqualTo("Câu cuối");
      assertThat(item.unreadCount()).isEqualTo(2);
      assertThat(item.customerEmail()).isEqualTo(customer.email());
    });

    service.claim(staff, id, false);
    Long last = service.getStaffMessages(id, 0).getLast().id();
    service.markReadByStaff(staff, id, last + 1000);
    var mine = service.getStaffConversations(staff, "mine", 0);
    assertThat(mine.mineCount()).isEqualTo(1);
    assertThat(mine.items().getFirst().unreadCount()).isZero();

    // Đánh dấu đã đọc quá tay không được nuốt tin đến sau.
    service.sendCustomerMessage(customer, new SendSupportMessageRequest("Tin mới", UUID.randomUUID()));
    assertThat(service.getStaffConversation(staff, id).unreadCount()).isEqualTo(1);

    service.sendStaffMessage(staff, id, new SendSupportMessageRequest("Chào bạn", UUID.randomUUID()));
    assertThat(service.getCurrent(customer).orElseThrow().unreadCount()).isEqualTo(1);
    service.closeByCustomer(customer);
    assertThat(service.getStaffConversations(staff, "closed", 0).items())
        .anyMatch(item -> item.id().equals(id) && "CUSTOMER".equals(item.closedBy()));
    assertThat(service.getStaffConversations(staff, "all", 0).items()).noneMatch(item -> item.id().equals(id));
  }

  @Test
  void idleConversationsAreClosedBySystemAfterOneDay() {
    AuthenticatedUser quiet = user("customer");
    AuthenticatedUser busy = user("customer");
    Long oldId = start(quiet, "Cũ");
    Long newId = start(busy, "Mới");
    jdbc.update("update support_conversation set last_message_at = now() - interval '25 hours' where id=?", oldId);

    OffsetDateTime cutoff = OffsetDateTime.now().minusHours(24);
    assertThat(service.findIdleConversationIds(cutoff)).contains(oldId).doesNotContain(newId);
    service.closeIdle(oldId, cutoff);
    service.closeIdle(newId, cutoff);

    assertThat(service.getCurrent(quiet).orElseThrow().closedBy()).isEqualTo("SYSTEM");
    assertThat(service.getCurrent(busy).orElseThrow().status()).isEqualTo("WAITING");
    assertThat(start(quiet, "Mở lại")).isNotEqualTo(oldId);
  }

  @Test
  void onlyActiveSupportStaffAreNotified() {
    AuthenticatedUser staff = user("customer_support");
    AuthenticatedUser locked = user("customer_support");
    jdbc.update("update user_account set locked_at = now() where id=?", locked.userId());
    AuthenticatedUser customer = user("customer");

    Long id = start(customer, "Có ai không");

    org.mockito.Mockito.verify(stream).pushSupportChat(staff.email(), id, "MESSAGE");
    org.mockito.Mockito.verify(stream, org.mockito.Mockito.never())
        .pushSupportChat(org.mockito.Mockito.eq(locked.email()), org.mockito.Mockito.anyLong(),
            org.mockito.Mockito.anyString());
  }

  private Long start(AuthenticatedUser customer, String message) {
    return service.start(customer, new StartSupportChatRequest(message, null, UUID.randomUUID())).id();
  }

  private AuthenticatedUser user(String role) {
    String email = role + "-" + UUID.randomUUID() + "@example.test";
    Long id = jdbc.queryForObject("""
        insert into user_account (email, password_hash, display_name, status, email_verified, created_at, updated_at)
        values (?, 'x', 'Người thử', 'active', true, now(), now()) returning id
        """, Long.class, email);
    jdbc.update("insert into user_role (user_id, role_id) select ?, id from auth_role where code = ?", id, role);
    return new AuthenticatedUser(id, email, "Người thử", List.of(role), List.of());
  }

  private static List<Object> race(List<Callable<Object>> jobs) throws Exception {
    CyclicBarrier barrier = new CyclicBarrier(jobs.size());
    try (var pool = Executors.newFixedThreadPool(jobs.size())) {
      List<Future<Object>> futures = jobs.stream().map(job -> pool.submit(() -> {
        barrier.await();
        return job.call();
      })).toList();
      List<Object> results = new ArrayList<>();
      for (Future<Object> future : futures) {
        try {
          results.add(future.get());
        } catch (ExecutionException exception) {
          results.add(exception.getCause());
        }
      }
      return results;
    }
  }

  private static String dbUser() {
    return System.getenv().getOrDefault("LOYALTY_TEST_DB_USER", "loyalty_test");
  }

  private static String dbPassword() {
    return System.getenv().getOrDefault("LOYALTY_TEST_DB_PASSWORD", "");
  }
}
