package com.qlvmb.airticket.service;

import com.qlvmb.airticket.domain.dto.MyNotificationResponse;
import com.qlvmb.airticket.domain.dto.NotificationOutboxResponse;
import com.qlvmb.airticket.domain.entity.BookingEntity;
import com.qlvmb.airticket.domain.entity.BookingSegmentEntity;
import com.qlvmb.airticket.domain.entity.FlightEntity;
import com.qlvmb.airticket.domain.entity.NotificationOutboxEntity;
import com.qlvmb.airticket.domain.entity.RefundRequestEntity;
import com.qlvmb.airticket.domain.entity.TicketEntity;
import com.qlvmb.airticket.exception.NotFoundException;
import com.qlvmb.airticket.repository.NotificationOutboxRepository;
import com.qlvmb.airticket.security.AuthenticatedUser;

import java.text.NumberFormat;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.lang.Nullable;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Transactional;
import java.util.concurrent.Executor;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class NotificationOutboxService {

  private static final Logger LOGGER = LoggerFactory.getLogger(NotificationOutboxService.class);
  private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
  private static final DateTimeFormatter EMAIL_DATE_TIME_FORMAT =
      DateTimeFormatter.ofPattern("HH:mm dd/MM/yyyy");

  private static final String TICKET_EMAIL_SUBJECT_PREFIX = "Vé điện tử cho mã đặt chỗ ";
  private static final String TICKET_EMAIL_SUBJECT_SUFFIX = " | Vietnam Airlines";
  private static final String FLIGHT_CANCELLATION_SUBJECT_PREFIX = "Cập nhật hành trình cho mã đặt chỗ ";
  private static final String FLIGHT_CANCELLATION_SUBJECT_SUFFIX = " | Vietnam Airlines";
  private static final String RETRY_NOT_FOUND_MESSAGE = "Không tìm thấy email cần gửi lại.";
  private static final String MAIL_DISABLED_MESSAGE = "Chưa bật cấu hình gửi email.";
  private static final String MAIL_SENDER_NOT_READY_MESSAGE = "Chưa cấu hình dịch vụ gửi email.";
  private static final String MAIL_FROM_NOT_READY_MESSAGE = "Chưa cấu hình email gửi.";
  private static final String MAIL_DELIVERY_FAILED_MESSAGE =
      "Không thể gửi email tới hộp thư người nhận lúc này.";
  private static final String EMPTY_PASSENGERS_MESSAGE = "- Chưa có thông tin hành khách";
  private static final String EMPTY_SEGMENTS_MESSAGE = "- Chưa có thông tin chặng bay";
  private static final String EMPTY_TICKETS_MESSAGE = "- Chưa có số vé";

  private static final String REFUND_STATUS_SUBJECT_PREFIX = "Kết quả hoàn vé cho mã đặt chỗ ";
  private static final String REFUND_STATUS_SUBJECT_SUFFIX = " | Vietnam Airlines";

  private final NotificationOutboxRepository notificationOutboxRepository;
  private final RealtimeFlightStreamService streamService;
  private final Executor deliveryExecutor;
  private final @Nullable JavaMailSender mailSender;
  private final boolean mailEnabled;
  private final String fromEmail;
  private final TransactionTemplate deliveryTransaction;

  @org.springframework.beans.factory.annotation.Autowired
  public NotificationOutboxService(
      NotificationOutboxRepository notificationOutboxRepository,
      RealtimeFlightStreamService streamService,
      @Qualifier("notificationDeliveryExecutor") Executor deliveryExecutor,
      @Nullable JavaMailSender mailSender,
      @Value("${app.mail.enabled}") boolean mailEnabled,
      @Value("${app.mail.from-email:}") String fromEmail,
      PlatformTransactionManager transactionManager
  ) {
    this.notificationOutboxRepository = notificationOutboxRepository;
    this.streamService=streamService;
    this.deliveryExecutor=deliveryExecutor;
    this.mailSender = mailSender;
    this.mailEnabled = mailEnabled;
    this.fromEmail = fromEmail;
    deliveryTransaction = new TransactionTemplate(transactionManager);
    deliveryTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  // Backward-compatible constructor for the preexisting unit tests.
  public NotificationOutboxService(NotificationOutboxRepository repository, JavaMailSender mailSender,
      boolean mailEnabled, String fromEmail, PlatformTransactionManager transactionManager) {
    this(repository, null, Runnable::run, mailSender, mailEnabled, fromEmail, transactionManager);
  }

  @Transactional
  public NotificationOutboxResponse createAndSendLoyaltyTierUpgradeEmail(
      String memberEmail, String bookingCode, String tierChange
  ) {
    NotificationOutboxEntity outbox = NotificationOutboxEntity.createLoyaltyTierUpgradeEmail(
        bookingCode, memberEmail, tierChange, OffsetDateTime.now(ZoneOffset.UTC));
    notificationOutboxRepository.save(outbox);
    dispatchDelivery(outbox);
    // Notify the member only after the loyalty transaction is committed.
    if (streamService != null && TransactionSynchronizationManager.isActualTransactionActive()
        && TransactionSynchronizationManager.isSynchronizationActive()) {
      Long id = outbox.getId();
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override public void afterCommit() { streamService.pushPrivate(memberEmail, id); }
      });
    }
    return toResponse(outbox);
  }

  @Transactional
  public NotificationOutboxResponse createAndSendTicketEmail(BookingEntity booking) {
    OffsetDateTime currentTime = OffsetDateTime.now(ZoneOffset.UTC);
    NotificationOutboxEntity outbox = NotificationOutboxEntity.createTicketEmail(
        booking.getBookingCode(),
        booking.getContact().getEmail(),
        TICKET_EMAIL_SUBJECT_PREFIX + booking.getBookingCode() + TICKET_EMAIL_SUBJECT_SUFFIX,
        buildTicketEmailBody(booking),
        currentTime
    );
    notificationOutboxRepository.save(outbox);
    dispatchDelivery(outbox);
    return toResponse(outbox);
  }

  @Transactional
  public NotificationOutboxResponse createAndSendFlightCancellationEmail(
      BookingEntity booking,
      FlightEntity flight,
      String cancellationNote
  ) {
    OffsetDateTime currentTime = OffsetDateTime.now(ZoneOffset.UTC);
    NotificationOutboxEntity outbox = NotificationOutboxEntity.createFlightCancellationEmail(
        booking.getBookingCode(),
        booking.getContact().getEmail(),
        FLIGHT_CANCELLATION_SUBJECT_PREFIX
            + booking.getBookingCode()
            + FLIGHT_CANCELLATION_SUBJECT_SUFFIX,
        buildFlightCancellationEmailBody(booking, flight, cancellationNote),
        currentTime
    );
    notificationOutboxRepository.save(outbox);
    dispatchDelivery(outbox);
    if(TransactionSynchronizationManager.isActualTransactionActive()&&TransactionSynchronizationManager.isSynchronizationActive()){
      Long id=outbox.getId();String email=outbox.getRecipientEmail();
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
       @Override public void afterCommit(){streamService.pushPrivate(email,id);}
      });
    }
    return toResponse(outbox);
  }

  @Transactional
  public NotificationOutboxResponse createAndSendRefundStatusEmail(
      BookingEntity booking,
      RefundRequestEntity refundRequest
  ) {
    OffsetDateTime currentTime = OffsetDateTime.now(ZoneOffset.UTC);
    NotificationOutboxEntity outbox = NotificationOutboxEntity.createRefundStatusEmail(
        booking.getBookingCode(),
        booking.getContact().getEmail(),
        REFUND_STATUS_SUBJECT_PREFIX + booking.getBookingCode() + REFUND_STATUS_SUBJECT_SUFFIX,
        buildRefundStatusEmailBody(booking, refundRequest),
        currentTime
    );
    notificationOutboxRepository.save(outbox);
    dispatchDelivery(outbox);
    return toResponse(outbox);
  }

  @Transactional(readOnly = true)
  public List<NotificationOutboxResponse> getNotifications() {
    return notificationOutboxRepository.findAllByOrderByCreatedAtDesc().stream()
        .map(this::toResponse)
        .toList();
  }

  @Transactional
  public NotificationOutboxResponse retryNotification(Long id) {
    NotificationOutboxEntity outbox = notificationOutboxRepository.findById(id)
        .orElseThrow(() -> new NotFoundException(RETRY_NOT_FOUND_MESSAGE));
    if (!NotificationOutboxEntity.STATUS_SENT.equals(outbox.getStatus())) {
      outbox.markRetrying(OffsetDateTime.now(ZoneOffset.UTC));
      send(outbox);
    }
    return toResponse(outbox);
  }

  private void send(NotificationOutboxEntity outbox) {
    OffsetDateTime currentTime = OffsetDateTime.now(ZoneOffset.UTC);
    if (!mailEnabled) {
      outbox.markFailed(MAIL_DISABLED_MESSAGE, currentTime);
      return;
    }
    if (mailSender == null) {
      outbox.markFailed(MAIL_SENDER_NOT_READY_MESSAGE, currentTime);
      return;
    }
    if (fromEmail == null || fromEmail.isBlank()) {
      outbox.markFailed(MAIL_FROM_NOT_READY_MESSAGE, currentTime);
      return;
    }

    try {
      SimpleMailMessage message = new SimpleMailMessage();
      message.setTo(outbox.getRecipientEmail());
      message.setFrom(fromEmail);
      message.setSubject(outbox.getSubject());
      message.setText(outbox.getBody());
      mailSender.send(message);
      outbox.markSent(currentTime);
    } catch (MailException exception) {
      outbox.markFailed(MAIL_DELIVERY_FAILED_MESSAGE, currentTime);
    } catch (RuntimeException exception) {
      outbox.markFailed(MAIL_DELIVERY_FAILED_MESSAGE, currentTime);
    }
  }

  private void dispatchDelivery(NotificationOutboxEntity outbox) {
    if (TransactionSynchronizationManager.isActualTransactionActive()
        && TransactionSynchronizationManager.isSynchronizationActive()) {
      Long outboxId = outbox.getId();
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override
        public void afterCommit() {
          try { deliveryExecutor.execute(() -> deliverPersistedOutbox(outboxId)); }
          catch (RuntimeException ex) { LOGGER.error("Email queued but executor rejected outbox {}",outboxId,ex); }
        }
      });
      return;
    }

    send(outbox);
  }

  private void deliverPersistedOutbox(Long outboxId) {
    if (outboxId == null) {
      return;
    }

    try {
      // Thay cập nhật sau commit bằng transaction mới để lưu trạng thái gửi thư.
      deliveryTransaction.executeWithoutResult(status ->
          notificationOutboxRepository.findById(outboxId).ifPresent(outbox -> {
            if (!NotificationOutboxEntity.STATUS_SENT.equals(outbox.getStatus())) {
              send(outbox);
              notificationOutboxRepository.save(outbox);
            }
          }));
    } catch (RuntimeException exception) {
      LOGGER.error("Chưa gửi được thông báo {}; dữ liệu đã commit được giữ nguyên.", outboxId, exception);
    }
  }

  private String buildTicketEmailBody(BookingEntity booking) {
    String passengers = booking.getPassengers().stream()
        .map(passenger -> "- " + passenger.getFullName() + " (" + formatPassengerType(passenger.getPassengerType()) + ")")
        .reduce((left, right) -> left + "\n" + right)
        .orElse(EMPTY_PASSENGERS_MESSAGE);

    String segments = booking.getSegments().stream()
        .map(this::formatSegment)
        .reduce((left, right) -> left + "\n" + right)
        .orElse(EMPTY_SEGMENTS_MESSAGE);

    String tickets = booking.getTickets().stream()
        .map(this::formatTicket)
        .reduce((left, right) -> left + "\n" + right)
        .orElse(EMPTY_TICKETS_MESSAGE);

    return """
        Xin chào %s,

        Chúng tôi xác nhận mã đặt chỗ %s đã thanh toán thành công và vé điện tử của bạn đã được phát hành.

        Thông tin hành khách:
        %s

        Thông tin hành trình:
        %s

        Số vé:
        %s

        Tổng tiền: %s
        Trạng thái thanh toán: Đã thanh toán

        Vui lòng lưu lại email này để xuất trình khi cần tra cứu, hỗ trợ hoặc đối chiếu thông tin hành trình.

        Trân trọng,
        Vietnam Airlines
        """.formatted(
        booking.getContact().getFullName(),
        booking.getBookingCode(),
        passengers,
        segments,
        tickets,
        formatAmount(booking.getTotalAmount(), booking.getCurrency())
    );
  }

  private String buildFlightCancellationEmailBody(
      BookingEntity booking,
      FlightEntity flight,
      String cancellationNote
  ) {
    return """
        Xin chào %s,

        Chúng tôi rất tiếc phải thông báo chuyến bay %s trong mã đặt chỗ %s đã được bộ phận vận hành hủy.

        Trạng thái hiện tại:
        - Đặt chỗ: Đã hủy
        - Vé điện tử: Đã hủy

        Thông tin chuyến bay bị ảnh hưởng:
        - Mã chuyến: %s
        - Hành trình: %s đến %s
        - Giờ khởi hành dự kiến: %s

        Ghi chú vận hành:
        %s

        Vui lòng liên hệ bộ phận hỗ trợ để được hướng dẫn đổi hành trình hoặc phương án hỗ trợ tiếp theo.

        Trân trọng,
        Vietnam Airlines
        """.formatted(
        booking.getContact().getFullName(),
        flight.getCode(),
        booking.getBookingCode(),
        flight.getCode(),
        flight.getOriginAirport().getCityName(),
        flight.getDestinationAirport().getCityName(),
        formatDateTime(flight.getDepartureAt()),
        cancellationNote
    );
  }

  private String buildRefundStatusEmailBody(
      BookingEntity booking,
      RefundRequestEntity refundRequest
  ) {
    boolean approved = RefundRequestEntity.STATUS_APPROVED.equals(refundRequest.getStatus());
    String refundStatusLabel = approved ? "Đã chấp thuận" : "Từ chối";
    String bookingStatusLabel = approved ? "Đặt chỗ đã hủy" : "Đặt chỗ tiếp tục hiệu lực";
    String nextStep = approved
        ? "Chúng tôi sẽ tiếp tục xử lý giao dịch hoàn tiền theo quy trình tại kênh thanh toán."
        : "Bạn có thể giữ nguyên hành trình hoặc liên hệ bộ phận hỗ trợ nếu cần được xem xét thêm.";

    return """
        Xin chào %s,

        Yêu cầu hoàn vé cho mã đặt chỗ %s đã được cập nhật.

        Kết quả xử lý:
        - Trạng thái yêu cầu: %s
        - Trạng thái đặt chỗ: %s
        - Lý do đã gửi: %s
        - Số tiền xem xét hoàn: %s

        %s

        Trân trọng,
        Vietnam Airlines
        """.formatted(
        booking.getContact().getFullName(),
        booking.getBookingCode(),
        refundStatusLabel,
        bookingStatusLabel,
        refundRequest.getReason(),
        formatAmount(refundRequest.getRefundAmount(), booking.getCurrency()),
        nextStep
    );
  }

  private String formatSegment(BookingSegmentEntity segment) {
    return "- " + segment.getFlightCode()
        + ": " + segment.getOriginCode()
        + " đến " + segment.getDestinationCode()
        + ", khởi hành " + formatDateTime(segment.getDepartureAt());
  }

  private String formatTicket(TicketEntity ticket) {
    return "- " + ticket.getTicketNumber() + ": " + ticket.getPassenger().getFullName();
  }

  private String formatAmount(long amount, String currency) {
    NumberFormat formatter = NumberFormat.getCurrencyInstance(Locale.forLanguageTag("vi-VN"));
    // Định dạng tiền Việt đã có ký hiệu ₫ nên chỉ ghi thêm mã với tiền tệ khác.
    return "VND".equals(currency) ? formatter.format(amount) : formatter.format(amount) + " " + currency;
  }

  // Email và thông báo luôn ghi giờ Việt Nam, không theo múi giờ lưu trong cơ sở dữ liệu.
  private String formatDateTime(OffsetDateTime value) {
    return value.atZoneSameInstant(VIETNAM_ZONE).format(EMAIL_DATE_TIME_FORMAT);
  }

  private String formatPassengerType(String passengerType) {
    return switch (passengerType) {
      case "adult" -> "Người lớn";
      case "child" -> "Trẻ em";
      case "infant" -> "Em bé";
      default -> passengerType;
    };
  }

  private NotificationOutboxResponse toResponse(NotificationOutboxEntity outbox) {
    return new NotificationOutboxResponse(
        outbox.getId(),
        outbox.getType(),
        outbox.getBookingCode(),
        outbox.getRecipientEmail(),
        outbox.getSubject(),
        outbox.getStatus(),
        outbox.getRetryCount(),
        outbox.getLastError(),
        outbox.getCreatedAt(),
        outbox.getUpdatedAt(),
        outbox.getSentAt()
    );
  }

  @Transactional(readOnly = true)
  public List<MyNotificationResponse> getMyNotifications(AuthenticatedUser authenticatedUser) {
    return notificationOutboxRepository
        .findTop20ByRecipientEmailIgnoreCaseOrderByCreatedAtDesc(authenticatedUser.email())
        .stream()
        .map(this::toMyNotificationResponse)
        .toList();
  }

  private MyNotificationResponse toMyNotificationResponse(NotificationOutboxEntity outbox) {
    return new MyNotificationResponse(
        outbox.getId(),
        outbox.getType(),
        outbox.getBookingCode(),
        outbox.getSubject(),
        outbox.getBody(),
        outbox.getStatus(),
        outbox.getCreatedAt(),
        outbox.getSentAt(),
        outbox.getFlightCode(),
        outbox.getReadAt()
    );
  }
  @Transactional
  public MyNotificationResponse markRead(AuthenticatedUser user,Long id){
    var n=notificationOutboxRepository.findByIdAndRecipientEmailIgnoreCase(id,user.email())
      .orElseThrow(()->new NotFoundException("Không tìm thấy thông báo."));
    n.markRead(OffsetDateTime.now());return toMyNotificationResponse(n);
  }
  @Transactional
  public void createFlightUpdate(BookingEntity booking,FlightEntity flight,String key,String subject,String body){
    if(notificationOutboxRepository.existsByDedupKey(key))return;
    var outbox=NotificationOutboxEntity.createFlightUpdate(booking.getBookingCode(),
      booking.getContact().getEmail(),flight.getCode(),key,subject,body,OffsetDateTime.now());
    notificationOutboxRepository.save(outbox);
    dispatchDelivery(outbox);
    if(TransactionSynchronizationManager.isActualTransactionActive()&&TransactionSynchronizationManager.isSynchronizationActive()){
      Long id=outbox.getId();String email=outbox.getRecipientEmail();
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
        @Override public void afterCommit(){streamService.pushPrivate(email,id);}
      });
    }
  }
}
