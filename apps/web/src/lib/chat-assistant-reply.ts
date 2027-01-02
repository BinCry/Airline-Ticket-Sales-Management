import type { ApiFlightCard, ApiFlightSearchCriteria } from "@qlvmb/shared-types";

import { ApiClientError } from "@/lib/api-client";
import type { AuthSession } from "@/lib/auth-session";
import { createBookingHandoffUrl, createHandoffSegmentFromFlight } from "@/lib/booking-flow";
import type {
  ChatIntent,
  FlightSearchProblem,
  FlightSlots
} from "@/lib/chat-assistant-intent";
import type {
  ChatBookingCard,
  ChatFlightCard,
  ChatPromptAction,
  ChatWidgetAction
} from "@/lib/chatbot-shared";
import { fetchFlightSearch, taoDuongDanTimChuyenBay } from "@/lib/flight-search-api";
import { fetchFlightStatus, taoDuongDanTinhTrangChuyenBay } from "@/lib/flight-status-api";
import { formatDate, formatDateTime } from "@/lib/format";
import { fetchManageBooking, type ManageBookingOverview } from "@/lib/manage-booking-api";

export interface AssistantReply {
  actions?: ChatWidgetAction[];
  booking?: ChatBookingCard;
  flights?: ChatFlightCard[];
  /** Tin riêng tư không được gửi sang máy chủ chat hoặc dịch vụ AI. */
  isPrivate: boolean;
  reply: string;
  slots: FlightSlots;
}

interface ReplyContext {
  session: AuthSession | null;
  slots: FlightSlots;
}

const MAX_FLIGHT_CARDS = 3;
const REQUEST_TIMEOUT_MS = 10_000;
const CUSTOMER_PERMISSION = "customer.self_service";
const HOTLINE = "1900 6868";
const SUPPORT_EMAIL = "support@vietnam-airlines.vn";

const staffAction: ChatPromptAction = { prompt: "Gặp nhân viên", label: "Gặp nhân viên" };

async function withTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      request,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Hết thời gian chờ.")), REQUEST_TIMEOUT_MS);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function hasStatus(error: unknown, ...statuses: number[]): boolean {
  return error instanceof ApiClientError && statuses.includes(error.status);
}

function toFlightCard(flight: ApiFlightCard, criteria: ApiFlightSearchCriteria): ChatFlightCard {
  const available = flight.fares.filter((fare) => fare.seatsLeft > 0);

  return {
    flightId: flight.flightId,
    code: flight.code,
    departureTime: flight.departureTime,
    arrivalTime: flight.arrivalTime,
    price: available.length > 0
      ? Math.min(...available.map((fare) => fare.price))
      : flight.baseFare,
    seatsLeft: available.reduce((total, fare) => total + fare.seatsLeft, 0),
    href: available.length > 0
      ? createBookingHandoffUrl(criteria, [createHandoffSegmentFromFlight(flight)])
      : null
  };
}

const problemReplies: Record<FlightSearchProblem, string> = {
  "invalid-date": "Ngày này không có trong lịch. Bạn nhập lại giúp mình, ví dụ: 5/1.",
  "past-date": "Ngày này đã qua. Bạn chọn một ngày từ hôm nay trở đi nhé.",
  "unclear-date": "Mình chưa rõ ngày bạn muốn bay. Bạn ghi cụ thể giúp mình, ví dụ: 5/1 hoặc thứ 6.",
  "same-place": "Điểm đi và điểm đến đang trùng nhau. Bạn cho mình biết lại nhé."
};

const missingReplies = {
  from: "Bạn muốn bay từ đâu?",
  to: "Bạn muốn bay đến đâu?",
  date: "Bạn muốn bay ngày nào? Ví dụ: 5/1 hoặc ngày mai."
};

async function replyFlightSearch(
  slots: FlightSlots,
  problem: FlightSearchProblem | null,
  hasReturn = false
): Promise<AssistantReply> {
  const base = { slots, isPrivate: false };

  if (problem) {
    return { ...base, reply: problemReplies[problem], actions: [staffAction] };
  }

  const { from, to, date } = slots;
  if (!from || !to || !date) {
    const missing = !from ? "from" : !to ? "to" : "date";
    return { ...base, reply: missingReplies[missing], actions: [staffAction] };
  }

  const criteria: ApiFlightSearchCriteria = {
    from: from.code,
    to: to.code,
    departureDate: date,
    returnDate: null,
    tripType: "one_way",
    adultCount: 1,
    childCount: 0,
    infantCount: 0
  };
  const route = `từ ${from.name} đến ${to.name} ngày ${formatDate(date)}`;
  const searchHref = taoDuongDanTimChuyenBay(criteria);

  try {
    const { outboundFlights } = await withTimeout(fetchFlightSearch(criteria));

    if (outboundFlights.length === 0) {
      return {
        ...base,
        reply: `Hiện chưa có chuyến đang mở bán ${route}. Bạn có thể cho mình một ngày khác.`,
        actions: [{ href: searchHref, label: "Mở trang tìm chuyến" }, staffAction]
      };
    }

    const isShortened = outboundFlights.length > MAX_FLIGHT_CARDS;
    return {
      ...base,
      reply:
        `Có ${outboundFlights.length} chuyến ${route}` +
        (isShortened ? `. Dưới đây là ${MAX_FLIGHT_CARDS} chuyến đầu:` : ":") +
        (hasReturn ? "\nMình mới xem chiều đi. Chiều về bạn chọn ở trang tìm chuyến nhé." : ""),
      flights: outboundFlights
        .slice(0, MAX_FLIGHT_CARDS)
        .map((flight) => toFlightCard(flight, criteria)),
      actions: [{ href: searchHref, label: "Xem tất cả" }, staffAction]
    };
  } catch {
    return {
      ...base,
      reply: `Mình chưa lấy được danh sách chuyến ${route}. Bạn thử lại sau ít phút hoặc mở trang tìm chuyến.`,
      actions: [{ href: searchHref, label: "Mở trang tìm chuyến" }, staffAction]
    };
  }
}

async function replyFlightStatus(code: string, slots: FlightSlots): Promise<AssistantReply> {
  const base = {
    slots,
    isPrivate: false,
    actions: [
      { href: taoDuongDanTinhTrangChuyenBay({ code }), label: "Mở trang tình trạng chuyến" },
      staffAction
    ]
  };

  try {
    const { flights } = await withTimeout(fetchFlightStatus({ code }));
    const flight = flights[0];

    if (!flight) {
      return {
        ...base,
        reply: `Chuyến ${code} không còn hiển thị trên trang tra cứu, thường là vì đã sát hoặc qua giờ bay. Bạn liên hệ nhân viên để biết thông tin mới nhất nhé.`
      };
    }

    return {
      ...base,
      reply: [
        `Chuyến ${flight.code}: ${flight.statusLabel}.`,
        `${flight.from} → ${flight.to}, ngày ${formatDate(flight.departureAt)}.`,
        `Khởi hành ${flight.departureTime}, đến nơi ${flight.arrivalTime}.`,
        flight.gate ? `Cửa: ${flight.gate}.` : ""
      ]
        .filter(Boolean)
        .join("\n")
    };
  } catch (error) {
    return {
      ...base,
      reply: hasStatus(error, 404)
        ? `Mình không tìm thấy chuyến ${code}. Bạn kiểm tra lại mã chuyến giúp mình nhé.`
        : `Mình chưa lấy được tình trạng chuyến ${code}. Bạn thử lại sau ít phút nhé.`
    };
  }
}

const bookingStatusLabels: Record<ManageBookingOverview["status"], string> = {
  held: "Đã giữ chỗ",
  ticketed: "Đã xuất vé",
  refund_pending: "Đang chờ duyệt hoàn vé",
  cancelled: "Đã hủy"
};

async function replyBooking(
  code: string | null,
  { session, slots }: ReplyContext
): Promise<AssistantReply> {
  const nextSlots: FlightSlots = {
    ...slots,
    awaiting: !code ? "booking" : slots.awaiting === "booking" ? null : slots.awaiting
  };
  const base = { slots: nextSlots, isPrivate: true };
  const canReadOwnBookings = session?.user.permissions.includes(CUSTOMER_PERMISSION) ?? false;

  if (!code) {
    return {
      ...base,
      reply: canReadOwnBookings
        ? "Bạn gửi mình mã đặt chỗ 6 ký tự để mình xem giúp nhé."
        : "Để tra cứu, bạn cần mã đặt chỗ 6 ký tự và email liên hệ đã dùng khi đặt vé. Hệ thống sẽ gửi OTP tới email đó để xác minh.",
      actions: [{ href: "/manage-booking", label: "Mở quản lý đặt chỗ" }, staffAction]
    };
  }

  const manageAction = {
    href: `/manage-booking?bookingCode=${encodeURIComponent(code)}`,
    label: "Mở quản lý đặt chỗ"
  };

  if (!session || !canReadOwnBookings) {
    return {
      ...base,
      reply: `Để xem đặt chỗ ${code}, bạn cần xác minh bằng email liên hệ và OTP. Mình đã điền sẵn mã ở trang bên dưới.`,
      actions: [manageAction, staffAction]
    };
  }

  try {
    const booking = await withTimeout(
      fetchManageBooking(code, session.accessToken, undefined, { showErrorToast: false })
    );

    return {
      ...base,
      reply: `Đây là đặt chỗ ${booking.bookingCode} của bạn:`,
      booking: {
        code: booking.bookingCode,
        statusLabel: bookingStatusLabels[booking.status] ?? booking.status,
        totalAmount: booking.priceSummary.totalAmount,
        segments: booking.segments.map((segment) => ({
          code: segment.code,
          route: `${segment.from} → ${segment.to}`,
          departureLabel: formatDateTime(segment.departureAt)
        }))
      },
      actions: [manageAction, staffAction]
    };
  } catch (error) {
    if (hasStatus(error, 401, 403)) {
      return {
        ...base,
        reply: "Phiên đăng nhập đã hết hạn. Bạn đăng nhập lại rồi hỏi mình nhé.",
        actions: [{ href: "/login", label: "Đăng nhập" }, staffAction]
      };
    }

    return {
      ...base,
      reply: hasStatus(error, 404)
        ? "Mình không thấy đặt chỗ này trong tài khoản của bạn. Nếu đặt bằng email khác, bạn tra cứu bằng email đó và OTP nhé."
        : "Mình chưa lấy được thông tin đặt chỗ. Bạn thử lại sau ít phút nhé.",
      actions: [manageAction, staffAction]
    };
  }
}

export async function buildAssistantReply(
  intent: Exclude<ChatIntent, { kind: "none" }>,
  context: ReplyContext
): Promise<AssistantReply> {
  switch (intent.kind) {
    case "staff":
      return {
        slots: context.slots,
        isPrivate: false,
        reply: `Bạn gọi tổng đài ${HOTLINE} hoặc gửi email tới ${SUPPORT_EMAIL} để gặp nhân viên nhé.`,
        actions: [
          { href: `tel:${HOTLINE.replace(/\s/g, "")}`, label: `Gọi ${HOTLINE}` },
          { href: `mailto:${SUPPORT_EMAIL}`, label: "Gửi email" }
        ]
      };
    case "booking":
      return replyBooking(intent.code, context);
    case "flight-status":
      return replyFlightStatus(intent.code, context.slots);
    case "flight-search":
      return replyFlightSearch(intent.slots, intent.problem, intent.hasReturn);
  }
}
