import Link from "next/link";

import type { StoredChatMessage } from "@/lib/chat-assistant-storage";
import type { ChatBookingCard, ChatFlightCard, ChatWidgetAction } from "@/lib/chatbot-shared";
import { formatCurrency } from "@/lib/format";

interface ChatMessageViewProps {
  disabled: boolean;
  message: StoredChatMessage;
  /** Gọi khi khách mở một trang khác của website. */
  onNavigate?: () => void;
  onOpenStaff: () => void;
  onPrompt: (prompt: string) => void;
}

function ActionItem({
  action,
  disabled,
  onNavigate,
  onOpenStaff,
  onPrompt
}: Omit<ChatMessageViewProps, "message"> & { action: ChatWidgetAction }) {
  if ("openStaff" in action) {
    return (
      <button type="button" className="chat-message-action" onClick={onOpenStaff}>
        {action.label}
      </button>
    );
  }

  if ("prompt" in action) {
    return (
      <button
        type="button"
        className="chat-message-action"
        disabled={disabled}
        onClick={() => onPrompt(action.prompt)}
      >
        {action.label}
      </button>
    );
  }

  return action.href.startsWith("/") ? (
    <Link href={action.href} className="chat-message-action" onClick={onNavigate}>
      {action.label}
    </Link>
  ) : (
    <a href={action.href} className="chat-message-action">
      {action.label}
    </a>
  );
}

function FlightCard({
  flight,
  onNavigate
}: {
  flight: ChatFlightCard;
  onNavigate?: () => void;
}) {
  return (
    <div className="chat-flight-card">
      <div className="chat-card-row">
        <strong>
          {flight.departureTime} → {flight.arrivalTime}
        </strong>
        <span>{flight.code}</span>
      </div>
      <div className="chat-card-row">
        <span>Từ {formatCurrency(flight.price)}</span>
        <span>{flight.seatsLeft > 0 ? `Còn ${flight.seatsLeft} ghế` : "Hết chỗ"}</span>
      </div>
      {flight.href ? (
        <Link
          href={flight.href}
          className="chat-message-action"
          aria-label={`Chọn chuyến này: ${flight.code}, khởi hành ${flight.departureTime}`}
          onClick={onNavigate}
        >
          Chọn chuyến này
        </Link>
      ) : null}
    </div>
  );
}

function BookingCard({ booking }: { booking: ChatBookingCard }) {
  return (
    <div className="chat-booking-card">
      <div className="chat-card-row">
        <strong>{booking.code}</strong>
        <span>{booking.statusLabel}</span>
      </div>
      {booking.segments.map((segment) => (
        <div key={`${segment.code}-${segment.departureLabel}`} className="chat-card-segment">
          <span>{segment.route}</span>
          <span>
            {segment.code}, {segment.departureLabel}
          </span>
        </div>
      ))}
      <div className="chat-card-row">
        <span>Tổng tiền</span>
        <strong>{formatCurrency(booking.totalAmount)}</strong>
      </div>
    </div>
  );
}

export function ChatMessageView({
  disabled,
  message,
  onNavigate,
  onOpenStaff,
  onPrompt
}: ChatMessageViewProps) {
  return (
    <div
      data-chat-role={message.role}
      className={`chat-message ${
        message.role === "assistant" ? "chat-message-bot" : "chat-message-user"
      }${message.pending ? " chat-message-pending" : ""}`}
    >
      {message.pending ? (
        <div className="chat-typing-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ) : null}
      <p>{message.content}</p>
      {message.flights?.map((flight) => (
        <FlightCard key={flight.flightId} flight={flight} onNavigate={onNavigate} />
      ))}
      {message.booking ? <BookingCard booking={message.booking} /> : null}
      {message.actions && message.actions.length > 0 && !message.pending ? (
        <div className="chat-message-actions">
          {message.actions.map((action) => (
            <ActionItem
              key={action.label}
              action={action}
              disabled={disabled}
              onNavigate={onNavigate}
              onOpenStaff={onOpenStaff}
              onPrompt={onPrompt}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
