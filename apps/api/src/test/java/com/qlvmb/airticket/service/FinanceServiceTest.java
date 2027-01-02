package com.qlvmb.airticket.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.qlvmb.airticket.domain.entity.AuditLogEntity;
import com.qlvmb.airticket.domain.entity.BookingContactEntity;
import com.qlvmb.airticket.domain.entity.BookingEntity;
import com.qlvmb.airticket.domain.entity.BookingPassengerEntity;
import com.qlvmb.airticket.domain.entity.BookingSegmentEntity;
import com.qlvmb.airticket.domain.entity.BaggageTrackingEntity;
import com.qlvmb.airticket.domain.entity.FlightFareInventoryEntity;
import com.qlvmb.airticket.domain.entity.RefundRequestEntity;
import com.qlvmb.airticket.domain.entity.TicketEntity;
import com.qlvmb.airticket.domain.entity.UserAccountEntity;
import com.qlvmb.airticket.exception.BadRequestException;
import com.qlvmb.airticket.exception.NotFoundException;
import com.qlvmb.airticket.repository.AuditLogRepository;
import com.qlvmb.airticket.repository.RefundRequestRepository;
import com.qlvmb.airticket.repository.BaggageTrackingRepository;
import com.qlvmb.airticket.repository.UserAccountRepository;
import com.qlvmb.airticket.security.AuthenticatedUser;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class FinanceServiceTest {

  @Mock
  private RefundRequestRepository refundRequestRepository;

  @Mock
  private NotificationOutboxService notificationOutboxService;

  @Mock
  private BaggageTrackingRepository baggageRepository;
  @Mock
  private BookingService bookingService;

  @Mock
  private UserAccountRepository userAccountRepository;
  @Mock
  private AuditLogRepository auditLogRepository;
  @Mock
  private UserAccountEntity actorAccount;

  private static final AuthenticatedUser ACTOR = new AuthenticatedUser(
      7L, "support@example.com", "Nhân viên hỗ trợ", List.of("customer_support"), List.of("backoffice.finance"));

  private FinanceService financeService;
  @Mock private SeatMapService seatMapService;

  @BeforeEach
  void setUp() {
    financeService = new FinanceService(refundRequestRepository, notificationOutboxService, seatMapService, baggageRepository, bookingService,
        userAccountRepository, auditLogRepository);
    org.mockito.Mockito.lenient().when(userAccountRepository.findOneWithRolesById(7L)).thenReturn(Optional.of(actorAccount));
    org.mockito.Mockito.lenient().when(bookingService.isRefundRequestCurrent(any())).thenReturn(true);
    org.mockito.Mockito.lenient().when(baggageRepository.findByBookingId(org.mockito.ArgumentMatchers.isNull()))
        .thenReturn(List.of());
  }

  @Test
  void approveRefund_shouldWaitForAirportReturnAfterCancelledFlight() {
    Fixture fixture = pendingRefundFixture();
    fixture.booking.markCancelled(OffsetDateTime.now());
    var baggage = mock(BaggageTrackingEntity.class);
    when(baggage.getTicket()).thenReturn(fixture.ticket);
    when(baggage.getStatus()).thenReturn("RETURN_PENDING");
    when(baggageRepository.findByBookingId(org.mockito.ArgumentMatchers.isNull())).thenReturn(List.of(baggage));
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void approveRefund_shouldAllowRegisteredBaggageRefund() {
    Fixture fixture = pendingRefundFixture();
    var baggage = mock(BaggageTrackingEntity.class);
    when(baggage.getTicket()).thenReturn(fixture.ticket);
    when(baggage.getStatus()).thenReturn("REGISTERED");
    when(baggageRepository.findByBookingId(org.mockito.ArgumentMatchers.isNull())).thenReturn(List.of(baggage));
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    var response = financeService.approveRefund(ACTOR, 55L);

    assertThat(response.status()).isEqualTo("approved");
  }

  @Test
  void approveRefund_shouldKeepBlockingAcceptedBaggage() {
    assertBaggageStatusBlocksRefund("ACCEPTED");
  }

  @Test
  void approveRefund_shouldKeepBlockingLoadedBaggage() {
    assertBaggageStatusBlocksRefund("LOADED");
  }

  private void assertBaggageStatusBlocksRefund(String status) {
    Fixture fixture = pendingRefundFixture();
    var baggage = mock(BaggageTrackingEntity.class);
    when(baggage.getTicket()).thenReturn(fixture.ticket);
    when(baggage.getStatus()).thenReturn(status);
    when(baggageRepository.findByBookingId(org.mockito.ArgumentMatchers.isNull()))
        .thenReturn(List.of(baggage));
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L))
        .isInstanceOf(BadRequestException.class);
  }

  @Test
  void approveRefund_shouldAllowDeliveredBaggageAndUseRequestAmount() {
    Fixture fixture = pendingRefundFixture();
    var baggage = mock(BaggageTrackingEntity.class);
    when(baggage.getTicket()).thenReturn(fixture.ticket);
    when(baggage.getStatus()).thenReturn("DELIVERED");
    when(baggageRepository.findByBookingId(org.mockito.ArgumentMatchers.isNull())).thenReturn(List.of(baggage));
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    var response = financeService.approveRefund(ACTOR, 55L);

    assertThat(response.status()).isEqualTo("approved");
    assertThat(response.refundAmount()).isEqualTo(fixture.refundRequest.getRefundAmount());
  }

  @Test
  void approveRefund_shouldRejectWhenRefundAmountChangedSinceRequest() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));
    when(bookingService.isRefundRequestCurrent(fixture.refundRequest)).thenReturn(false);

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L))
        .isInstanceOf(BadRequestException.class)
        .hasMessage("Dữ liệu vé hoặc hành lý đã thay đổi kể từ khi tạo yêu cầu; vui lòng từ chối yêu cầu này.");

    assertThat(fixture.refundRequest.getStatus()).isEqualTo(RefundRequestEntity.STATUS_PENDING);
    assertThat(fixture.ticket.getStatus()).isEqualTo(TicketEntity.STATUS_ISSUED);
  }

  @Test
  void approveRefund_shouldRejectWhenRequestedTicketWasCheckedInAfterRequest() {
    Fixture fixture = pendingRefundFixture();
    fixture.ticket.markCheckedIn(OffsetDateTime.now());
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));
    when(bookingService.isRefundRequestCurrent(fixture.refundRequest)).thenReturn(false);

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L))
        .isInstanceOf(BadRequestException.class)
        .hasMessage("Dữ liệu vé hoặc hành lý đã thay đổi kể từ khi tạo yêu cầu; vui lòng từ chối yêu cầu này.");

    assertThat(fixture.refundRequest.getStatus()).isEqualTo(RefundRequestEntity.STATUS_PENDING);
  }

  @Test
  void approveRefund_shouldApproveRefundCancelBookingTicketsAndReleaseSeats() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    var response = financeService.approveRefund(ACTOR, 55L);

    assertThat(response.status()).isEqualTo("approved");
    assertThat(response.bookingStatus()).isEqualTo("cancelled");
    assertThat(fixture.refundRequest.getStatus()).isEqualTo(RefundRequestEntity.STATUS_APPROVED);
    assertThat(fixture.booking.getStatus()).isEqualTo(BookingEntity.STATUS_CANCELLED);
    assertThat(fixture.ticket.getStatus()).isEqualTo(TicketEntity.STATUS_CANCELLED);
    verify(fixture.inventory).releaseSeats(1);
    verify(notificationOutboxService).createAndSendRefundStatusEmail(fixture.booking, fixture.refundRequest);
  }

  @Test
  void rejectRefund_shouldRejectRefundAndRestoreBookingToTicketed() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    var response = financeService.rejectRefund(ACTOR, 55L);

    assertThat(response.status()).isEqualTo("rejected");
    assertThat(response.bookingStatus()).isEqualTo("ticketed");
    assertThat(fixture.refundRequest.getStatus()).isEqualTo(RefundRequestEntity.STATUS_REJECTED);
    assertThat(fixture.booking.getStatus()).isEqualTo(BookingEntity.STATUS_TICKETED);
    assertThat(fixture.ticket.getStatus()).isEqualTo(TicketEntity.STATUS_ISSUED);
    verify(notificationOutboxService).createAndSendRefundStatusEmail(fixture.booking, fixture.refundRequest);
  }

  @Test
  void approveRefund_shouldWriteAuditLogWithActor() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    financeService.approveRefund(ACTOR, 55L);

    assertAudit("finance.refund.approve", "duyệt");
  }

  @Test
  void rejectRefund_shouldWriteAuditLogWithActor() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    financeService.rejectRefund(ACTOR, 55L);

    assertAudit("finance.refund.reject", "từ chối");
  }

  @Test
  void approveRefund_shouldNotWriteAuditLogWhenRejectedByRules() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));
    when(bookingService.isRefundRequestCurrent(fixture.refundRequest)).thenReturn(false);

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L)).isInstanceOf(BadRequestException.class);

    org.mockito.Mockito.verifyNoInteractions(auditLogRepository);
  }

  private void assertAudit(String action, String verb) {
    ArgumentCaptor<AuditLogEntity> captor = ArgumentCaptor.forClass(AuditLogEntity.class);
    verify(auditLogRepository).save(captor.capture());
    AuditLogEntity log = captor.getValue();
    assertThat(log.getActorUserAccount()).isSameAs(actorAccount);
    assertThat(log.getAction()).isEqualTo(action);
    assertThat(log.getTargetType()).isEqualTo("refund_request");
    assertThat(log.getTargetId()).isEqualTo("55");
    assertThat(log.getDetail()).contains(verb, "A6C2P1", "1490000");
  }

  @Test
  void approveRefund_shouldKeepBookingTicketedWhenOnlyReturnLegIsRefunded() {
    PartialFixture fixture = pendingPartialRefundFixture();
    when(refundRequestRepository.lockDetailedById(56L)).thenReturn(Optional.of(fixture.refundRequest));

    var response = financeService.approveRefund(ACTOR, 56L);

    assertThat(response.status()).isEqualTo("approved");
    assertThat(response.bookingStatus()).isEqualTo("ticketed");
    assertThat(fixture.outboundTicket.getStatus()).isEqualTo(TicketEntity.STATUS_CHECKED_IN);
    assertThat(fixture.returnTicket.getStatus()).isEqualTo(TicketEntity.STATUS_CANCELLED);
    verify(fixture.returnInventory).releaseSeats(1);
  }

  @Test
  void approveRefund_shouldRejectWhenRefundNoLongerPending() {
    Fixture fixture = pendingRefundFixture();
    fixture.refundRequest.markApproved(OffsetDateTime.now());
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L))
        .isInstanceOf(BadRequestException.class)
        .hasMessage("Yêu cầu hoàn vé này không còn ở trạng thái chờ duyệt.");
  }

  @Test
  void rejectRefund_shouldRejectWhenRefundNoLongerPending() {
    Fixture fixture = pendingRefundFixture();
    fixture.booking.markTicketedAgain(OffsetDateTime.now());
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    assertThatThrownBy(() -> financeService.rejectRefund(ACTOR, 55L))
        .isInstanceOf(BadRequestException.class)
        .hasMessage("Yêu cầu hoàn vé này không còn ở trạng thái có thể từ chối.");
  }

  @Test
  void approveRefund_shouldThrowNotFoundWhenRefundMissing() {
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.empty());

    assertThatThrownBy(() -> financeService.approveRefund(ACTOR, 55L))
        .isInstanceOf(NotFoundException.class)
        .hasMessage("Không tìm thấy yêu cầu hoàn vé tương ứng.");
  }

  @Test
  void getRefunds_shouldReturnNewestFirst() {
    Fixture newer = pendingRefundFixture("B7D4Q2", 66L, OffsetDateTime.parse("2026-05-11T10:00:00+07:00"));
    Fixture older = pendingRefundFixture("A6C2P1", 55L, OffsetDateTime.parse("2026-05-10T10:00:00+07:00"));
    when(refundRequestRepository.findAllDetailedOrderByCreatedAtDesc())
        .thenReturn(List.of(newer.refundRequest, older.refundRequest));

    var response = financeService.getRefunds();

    assertThat(response).hasSize(2);
    assertThat(response.get(0).bookingCode()).isEqualTo("B7D4Q2");
    assertThat(response.get(1).bookingCode()).isEqualTo("A6C2P1");
  }

  @Test
  void hideResolvedRefund_shouldHideWhenRefundAlreadyProcessed() {
    Fixture fixture = pendingRefundFixture();
    fixture.refundRequest.markApproved(OffsetDateTime.now());
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    financeService.hideResolvedRefund(55L);

    assertThat(fixture.refundRequest.isHidden()).isTrue();
  }

  @Test
  void hideResolvedRefund_shouldRejectWhenPending() {
    Fixture fixture = pendingRefundFixture();
    when(refundRequestRepository.lockDetailedById(55L)).thenReturn(Optional.of(fixture.refundRequest));

    assertThatThrownBy(() -> financeService.hideResolvedRefund(55L))
        .isInstanceOf(BadRequestException.class)
        .hasMessage("Yêu cầu hoàn vé đang chờ duyệt, chưa thể xóa khỏi danh sách.");
  }

  private Fixture pendingRefundFixture() {
    return pendingRefundFixture("A6C2P1", 55L, OffsetDateTime.parse("2026-05-10T10:00:00+07:00"));
  }

  private Fixture pendingRefundFixture(String bookingCode, long refundRequestId, OffsetDateTime refundCreatedAt) {
    OffsetDateTime createdAt = refundCreatedAt.minusDays(1);
    FlightFareInventoryEntity inventory = mock(FlightFareInventoryEntity.class);

    BookingEntity booking = BookingEntity.createHold(
        bookingCode,
        "one_way",
        1490000L,
        0L,
        1490000L,
        "VND",
        createdAt,
        createdAt.plusMinutes(BookingService.HOLD_MINUTES)
    );

    booking.assignContact(BookingContactEntity.create(
        booking,
        "Nguyen Van A",
        "a@example.com",
        "0912345678"
    ));

    BookingPassengerEntity passenger = BookingPassengerEntity.create(
        booking,
        "Nguyen Van A",
        "adult",
        LocalDate.of(1995, 5, 12),
        "CCCD",
        "079123456789",
        createdAt
    );
    booking.addPassenger(passenger);
    booking.addSegment(BookingSegmentEntity.create(
        booking,
        inventory,
        "AU201",
        "Thanh pho Ho Chi Minh",
        "Ha Noi",
        "SGN",
        "HAN",
        OffsetDateTime.parse("2026-06-01T06:10:00+07:00"),
        OffsetDateTime.parse("2026-06-01T08:20:00+07:00"),
        "pho_thong_tiet_kiem",
        "Pho thong tiet kiem",
        1490000L,
        1,
        1490000L,
        createdAt
    ));
    booking.markTicketed("SANDBOX-000000000001", createdAt.plusMinutes(5));

    TicketEntity ticket = TicketEntity.issue(
        booking,
        passenger,
        "7380000000001",
        createdAt.plusMinutes(5)
    );
    booking.addTicket(ticket);
    RefundRequestEntity refundRequest = RefundRequestEntity.createPending(
        booking,
        "Thay doi ke hoach",
        booking.getTotalAmount(),
        refundCreatedAt
    );
    booking.addRefundRequest(refundRequest);
    booking.markRefundPending(refundCreatedAt);

    setRefundRequestId(refundRequest, refundRequestId);
    return new Fixture(booking, refundRequest, ticket, inventory);
  }

  private void setRefundRequestId(RefundRequestEntity refundRequest, long refundRequestId) {
    try {
      var field = RefundRequestEntity.class.getDeclaredField("id");
      field.setAccessible(true);
      field.set(refundRequest, refundRequestId);
    } catch (ReflectiveOperationException exception) {
      throw new IllegalStateException("Không thể gán mã yêu cầu hoàn vé cho dữ liệu kiểm thử.", exception);
    }
  }

  private record Fixture(
      BookingEntity booking,
      RefundRequestEntity refundRequest,
      TicketEntity ticket,
      FlightFareInventoryEntity inventory
  ) {
  }

  private PartialFixture pendingPartialRefundFixture() {
    OffsetDateTime createdAt = OffsetDateTime.parse("2026-05-09T10:00:00+07:00");
    FlightFareInventoryEntity outboundInventory = mock(FlightFareInventoryEntity.class);
    when(outboundInventory.getId()).thenReturn(20101L);
    FlightFareInventoryEntity returnInventory = mock(FlightFareInventoryEntity.class);
    when(returnInventory.getId()).thenReturn(20102L);

    BookingEntity booking = BookingEntity.createHold(
        "A6C2R1",
        "round_trip",
        2980000L,
        0L,
        2980000L,
        "VND",
        createdAt,
        createdAt.plusMinutes(BookingService.HOLD_MINUTES)
    );

    booking.assignContact(BookingContactEntity.create(
        booking,
        "Nguyen Van A",
        "a@example.com",
        "0912345678"
    ));

    BookingPassengerEntity passenger = BookingPassengerEntity.create(
        booking,
        "Nguyen Van A",
        "adult",
        LocalDate.of(1995, 5, 12),
        "CCCD",
        "079123456789",
        createdAt
    );
    booking.addPassenger(passenger);

    BookingSegmentEntity outboundSegment = BookingSegmentEntity.create(
        booking,
        outboundInventory,
        "AU201",
        "Thanh pho Ho Chi Minh",
        "Ha Noi",
        "SGN",
        "HAN",
        OffsetDateTime.parse("2026-06-01T06:10:00+07:00"),
        OffsetDateTime.parse("2026-06-01T08:20:00+07:00"),
        "pho_thong_tiet_kiem",
        "Pho thong tiet kiem",
        1490000L,
        1,
        1490000L,
        createdAt
    );
    booking.addSegment(outboundSegment);

    BookingSegmentEntity returnSegment = BookingSegmentEntity.create(
        booking,
        returnInventory,
        "AU202",
        "Ha Noi",
        "Thanh pho Ho Chi Minh",
        "HAN",
        "SGN",
        OffsetDateTime.parse("2026-06-05T18:10:00+07:00"),
        OffsetDateTime.parse("2026-06-05T20:20:00+07:00"),
        "pho_thong_tiet_kiem",
        "Pho thong tiet kiem",
        1490000L,
        1,
        1490000L,
        createdAt
    );
    booking.addSegment(returnSegment);
    booking.markTicketed("SANDBOX-000000000002", createdAt.plusMinutes(5));

    TicketEntity outboundTicket = TicketEntity.issue(
        booking,
        passenger,
        outboundSegment,
        "7380000000101",
        createdAt.plusMinutes(5)
    );
    outboundTicket.markCheckedIn(createdAt.plusMinutes(6));
    booking.addTicket(outboundTicket);

    TicketEntity returnTicket = TicketEntity.issue(
        booking,
        passenger,
        returnSegment,
        "7380000000102",
        createdAt.plusMinutes(5)
    );
    booking.addTicket(returnTicket);

    RefundRequestEntity refundRequest = RefundRequestEntity.createPending(
        booking,
        "Khong bay chang ve",
        1490000L,
        createdAt.plusMinutes(7),
        List.of(returnTicket)
    );
    booking.addRefundRequest(refundRequest);
    booking.markRefundPending(createdAt.plusMinutes(7));

    setRefundRequestId(refundRequest, 56L);
    return new PartialFixture(booking, refundRequest, outboundTicket, returnTicket, returnInventory);
  }

  private record PartialFixture(
      BookingEntity booking,
      RefundRequestEntity refundRequest,
      TicketEntity outboundTicket,
      TicketEntity returnTicket,
      FlightFareInventoryEntity returnInventory
  ) {
  }
}
