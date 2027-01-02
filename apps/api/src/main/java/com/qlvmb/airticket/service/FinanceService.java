package com.qlvmb.airticket.service;

import com.qlvmb.airticket.domain.dto.FinanceRefundItem;
import com.qlvmb.airticket.domain.entity.AuditLogEntity;
import com.qlvmb.airticket.domain.entity.BookingContactEntity;
import com.qlvmb.airticket.domain.entity.BookingEntity;
import com.qlvmb.airticket.domain.entity.RefundRequestEntity;
import com.qlvmb.airticket.domain.entity.TicketEntity;
import com.qlvmb.airticket.domain.entity.UserAccountEntity;
import com.qlvmb.airticket.exception.BadRequestException;
import com.qlvmb.airticket.exception.NotFoundException;
import com.qlvmb.airticket.repository.AuditLogRepository;
import com.qlvmb.airticket.repository.RefundRequestRepository;
import com.qlvmb.airticket.repository.UserAccountRepository;
import com.qlvmb.airticket.security.AuthenticatedUser;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class FinanceService {

  private static final String REFUND_NOT_FOUND_MESSAGE =
      "Không tìm thấy yêu cầu hoàn vé tương ứng.";
  private static final String REFUND_APPROVE_INVALID_MESSAGE =
      "Yêu cầu hoàn vé này không còn ở trạng thái chờ duyệt.";
  private static final String REFUND_REJECT_INVALID_MESSAGE =
      "Yêu cầu hoàn vé này không còn ở trạng thái có thể từ chối.";
  private static final String REFUND_HIDE_INVALID_MESSAGE =
      "Yêu cầu hoàn vé đang chờ duyệt, chưa thể xóa khỏi danh sách.";
  private static final String REFUND_STATE_CHANGED_MESSAGE =
      "Dữ liệu vé hoặc hành lý đã thay đổi kể từ khi tạo yêu cầu; vui lòng từ chối yêu cầu này.";

  private final RefundRequestRepository refundRequestRepository;
  private final NotificationOutboxService notificationOutboxService;
  private final SeatMapService seatMapService;
  private final com.qlvmb.airticket.repository.BaggageTrackingRepository baggageRepository;
  private final BookingService bookingService;
  private final UserAccountRepository userAccountRepository;
  private final AuditLogRepository auditLogRepository;

  @org.springframework.beans.factory.annotation.Autowired
  public FinanceService(
      RefundRequestRepository refundRequestRepository,
      NotificationOutboxService notificationOutboxService,
      SeatMapService seatMapService,
      com.qlvmb.airticket.repository.BaggageTrackingRepository baggageRepository,
      BookingService bookingService,
      UserAccountRepository userAccountRepository,
      AuditLogRepository auditLogRepository
  ) {
    this.refundRequestRepository = refundRequestRepository;
    this.notificationOutboxService = notificationOutboxService;
    this.seatMapService = seatMapService;
    this.baggageRepository = baggageRepository;
    this.bookingService = bookingService;
    this.userAccountRepository = userAccountRepository;
    this.auditLogRepository = auditLogRepository;
  }

  @Transactional(readOnly = true)
  public List<FinanceRefundItem> getRefunds() {
    return refundRequestRepository.findAllDetailedOrderByCreatedAtDesc().stream()
        .map(this::mapRefundItem)
        .toList();
  }

  @Transactional
  public FinanceRefundItem approveRefund(AuthenticatedUser actor, long refundRequestId) {
    RefundRequestEntity refundRequest = lockRefundRequest(refundRequestId);
    BookingEntity booking = refundRequest.getBooking();

    if (!refundRequest.isPending() || (!booking.isRefundPending() && !booking.isCancelled())) {
      throw new BadRequestException(REFUND_APPROVE_INVALID_MESSAGE);
    }

    OffsetDateTime currentTime = OffsetDateTime.now();
    List<TicketEntity> requestedTickets = refundRequest.getRequestedTickets().isEmpty()
        ? booking.getTickets().stream().toList()
        : refundRequest.getRequestedTickets().stream().toList();
    Map<Long, Integer> releaseCountByInventoryId = new LinkedHashMap<>();

    var ticketIds=requestedTickets.stream().map(TicketEntity::getId).collect(java.util.stream.Collectors.toSet());
    boolean awaitingReturn=baggageRepository.findByBookingId(booking.getId()).stream()
      .anyMatch(b->ticketIds.contains(b.getTicket().getId()) &&
        ("ACCEPTED".equals(b.getStatus())||"LOADED".equals(b.getStatus())||"RETURN_PENDING".equals(b.getStatus())));
    if(awaitingReturn)throw new BadRequestException("Cần trả hành lý tại quầy trước khi duyệt hoàn.");
    if (!bookingService.isRefundRequestCurrent(refundRequest)) {
      throw new BadRequestException(REFUND_STATE_CHANGED_MESSAGE);
    }
    refundRequest.markApproved(currentTime);
    requestedTickets.forEach(ticket -> {
      if (!TicketEntity.STATUS_CANCELLED.equals(ticket.getStatus())) {
        Long inventoryId = ticket.getSegment().getInventory().getId();
        releaseCountByInventoryId.merge(inventoryId, 1, Integer::sum);
        ticket.markCancelled(currentTime);
      }
    });

    booking.getSegments().forEach(segment -> {
      Integer releaseCount = releaseCountByInventoryId.get(segment.getInventory().getId());
      if (releaseCount != null && releaseCount > 0) {
        segment.getInventory().releaseSeats(releaseCount);
      }
    });

    boolean hasRemainingActiveTickets = booking.getTickets().stream()
        .anyMatch(ticket -> !TicketEntity.STATUS_CANCELLED.equals(ticket.getStatus()));
    if (hasRemainingActiveTickets) {
      if (booking.isRefundPending()) {
        booking.markTicketedAgain(currentTime);
      }
    } else {
      booking.markCancelled(currentTime);
    }
    writeAudit(actor, "finance.refund.approve", "duyệt", refundRequest, currentTime);
    notificationOutboxService.createAndSendRefundStatusEmail(booking, refundRequest);

    return mapRefundItem(refundRequest);
  }

  @Transactional
  public FinanceRefundItem rejectRefund(AuthenticatedUser actor, long refundRequestId) {
    RefundRequestEntity refundRequest = lockRefundRequest(refundRequestId);
    BookingEntity booking = refundRequest.getBooking();

    if (!refundRequest.isPending() || (!booking.isRefundPending() && !booking.isCancelled())) {
      throw new BadRequestException(REFUND_REJECT_INVALID_MESSAGE);
    }

    OffsetDateTime currentTime = OffsetDateTime.now();
    refundRequest.markRejected(currentTime);
    if (booking.isRefundPending()) {
      booking.markTicketedAgain(currentTime);
    }
    writeAudit(actor, "finance.refund.reject", "từ chối", refundRequest, currentTime);
    notificationOutboxService.createAndSendRefundStatusEmail(booking, refundRequest);

    return mapRefundItem(refundRequest);
  }

  @Transactional
  public void hideResolvedRefund(long refundRequestId) {
    RefundRequestEntity refundRequest = lockRefundRequest(refundRequestId);
    if (refundRequest.isPending()) {
      throw new BadRequestException(REFUND_HIDE_INVALID_MESSAGE);
    }
    refundRequest.hideFromUi(OffsetDateTime.now());
  }

  // Nhật ký được ghi cùng giao dịch với quyết định hoàn tiền để không có quyết định nào thiếu người chịu trách nhiệm.
  private void writeAudit(
      AuthenticatedUser actor,
      String action,
      String verb,
      RefundRequestEntity refundRequest,
      OffsetDateTime createdAt
  ) {
    UserAccountEntity actorAccount = userAccountRepository.findOneWithRolesById(actor.userId())
        .orElseThrow(() -> new NotFoundException("Không tìm thấy tài khoản nội bộ đang thao tác."));
    auditLogRepository.save(AuditLogEntity.create(
        actorAccount,
        action,
        "refund_request",
        String.valueOf(refundRequest.getId()),
        "Nhân viên đã " + verb + " yêu cầu hoàn vé của đặt chỗ " + refundRequest.getBooking().getBookingCode()
            + ", số tiền " + refundRequest.getRefundAmount() + " VND.",
        createdAt
    ));
  }

  private RefundRequestEntity lockRefundRequest(long refundRequestId) {
    seatMapService.lockRefundFlights(refundRequestId);
    return refundRequestRepository.lockDetailedById(refundRequestId)
        .orElseThrow(() -> new NotFoundException(REFUND_NOT_FOUND_MESSAGE));
  }

  private FinanceRefundItem mapRefundItem(RefundRequestEntity refundRequest) {
    BookingEntity booking = refundRequest.getBooking();
    BookingContactEntity contact = booking.getContact();

    return new FinanceRefundItem(
        refundRequest.getId(),
        booking.getBookingCode(),
        mapBookingStatus(booking.getStatus()),
        contact == null ? "Chưa có thông tin liên hệ" : contact.getFullName(),
        refundRequest.getReason(),
        refundRequest.getRefundAmount(),
        mapRefundStatus(refundRequest.getStatus()),
        refundRequest.getCreatedAt()
    );
  }

  private String mapBookingStatus(String status) {
    return switch (status) {
      case BookingEntity.STATUS_HOLD -> "held";
      case BookingEntity.STATUS_TICKETED -> "ticketed";
      case BookingEntity.STATUS_REFUND_PENDING -> "refund_pending";
      case BookingEntity.STATUS_CANCELLED -> "cancelled";
      default -> status == null ? "held" : status.toLowerCase();
    };
  }

  private String mapRefundStatus(String status) {
    return switch (status) {
      case RefundRequestEntity.STATUS_PENDING -> "pending";
      case RefundRequestEntity.STATUS_APPROVED -> "approved";
      case RefundRequestEntity.STATUS_REJECTED -> "rejected";
      default -> status == null ? "pending" : status.toLowerCase();
    };
  }
}
