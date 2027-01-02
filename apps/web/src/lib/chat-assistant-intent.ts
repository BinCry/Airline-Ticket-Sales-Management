import {
  findBookingCode,
  findFlightCode,
  findLocations,
  findPhrase,
  parseTravelDate,
  tokenizeChatText,
  type ChatLocation,
  type ChatToken,
  type LocationMention
} from "@/lib/chat-assistant-parse";
import { looksLikeWeatherQuestion } from "@/lib/chatbot-shared";

export interface FlightSlots {
  from: ChatLocation | null;
  to: ChatLocation | null;
  date: string | null;
  awaiting: "from" | "to" | "date" | null;
}

export const EMPTY_FLIGHT_SLOTS: FlightSlots = {
  from: null,
  to: null,
  date: null,
  awaiting: null
};

export type FlightSearchProblem = "invalid-date" | "past-date" | "same-place";

export type ChatIntent =
  | { kind: "staff" }
  | { kind: "booking"; code: string | null }
  | { kind: "flight-status"; code: string }
  | { kind: "flight-search"; slots: FlightSlots; problem: FlightSearchProblem | null }
  | { kind: "none" };

// Câu trả lời cho phần đang hỏi thường ngắn; câu dài hơn được xét như câu hỏi mới.
const MAX_ANSWER_WORDS = 8;

function hasAny(tokens: ChatToken[], phrases: string[]): boolean {
  return phrases.some((phrase) => findPhrase(tokens, phrase) >= 0);
}

function isStaffRequest(tokens: ChatToken[]): boolean {
  if (hasAny(tokens, ["người thật", "tổng đài", "hotline", "tư vấn viên"])) {
    return true;
  }

  return (
    hasAny(tokens, ["nhân viên"]) &&
    (tokens.length === 2 ||
      hasAny(tokens, ["gặp", "nói chuyện", "liên hệ", "chat", "gọi", "kết nối"]))
  );
}

function isAfterSalesQuestion(tokens: ChatToken[]): boolean {
  return hasAny(tokens, [
    "hoàn",
    "đổi",
    "hủy",
    "hành lý",
    "check in",
    "checkin",
    "thủ tục",
    "thanh toán",
    "voucher",
    "trễ",
    "lỡ chuyến",
    "tình trạng",
    "email",
    "hóa đơn",
    "giấy tờ"
  ]);
}

function mentionsFlight(tokens: ChatToken[]): boolean {
  if (hasAny(tokens, ["chuyến", "vé", "lịch bay"])) {
    return true;
  }

  // Bỏ qua "sân bay" và "bay gio" (bây giờ gõ không dấu).
  return tokens.some((token, index) => {
    const previous = tokens[index - 1]?.plain;
    const isNow = tokens[index + 1]?.plain === "gio" && previous !== "gio";

    return findPhrase([token], "bay") === 0 && previous !== "san" && !isNow;
  });
}

function isRoute(tokens: ChatToken[], [first, second]: LocationMention[]): boolean {
  if (!first || !second) {
    return false;
  }

  const between = tokens.slice(first.end, second.start);
  if (/[,;/&+]/.test(tokens[second.start].before) || between.length > 3) {
    return false;
  }

  return between.length === 0 || hasAny(between, ["đi", "đến", "tới", "ra", "vào", "về"]);
}

function isOrigin(tokens: ChatToken[], mention: LocationMention): boolean {
  let index = mention.start - 1;
  while (["san", "bay", "thanh", "pho", "tp"].includes(tokens[index]?.plain ?? "")) {
    index -= 1;
  }

  return tokens[index] !== undefined && findPhrase([tokens[index]], "từ") === 0;
}

function toLocation({ code, name }: LocationMention): ChatLocation {
  return { code, name };
}

function applyLocations(
  tokens: ChatToken[],
  mentions: LocationMention[],
  slots: FlightSlots
): { from: ChatLocation | null; to: ChatLocation | null } {
  const [first, second] = mentions;

  if (!first) {
    return { from: slots.from, to: slots.to };
  }

  if (second) {
    return isOrigin(tokens, second) && !isOrigin(tokens, first)
      ? { from: toLocation(second), to: toLocation(first) }
      : { from: toLocation(first), to: toLocation(second) };
  }

  const location = toLocation(first);
  if (isOrigin(tokens, first) || slots.awaiting === "from") {
    return { from: location, to: slots.to };
  }

  // "Có chuyến về Huế không?" sau khi vừa tìm Huế đi Hà Nội là hỏi chiều ngược lại.
  const isReturn = slots.awaiting === null && slots.from?.code === location.code && slots.to;
  return { from: isReturn ? slots.to : slots.from, to: location };
}

export function resolveChatIntent(
  message: string,
  slots: FlightSlots,
  todayIso: string
): ChatIntent {
  const tokens = tokenizeChatText(message);

  if (isStaffRequest(tokens)) {
    return { kind: "staff" };
  }

  const hasBookingPhrase = hasAny(tokens, ["mã đặt chỗ", "booking", "PNR"]);
  const bookingCode = findBookingCode(
    message,
    hasBookingPhrase ||
      (hasAny(tokens, ["đặt chỗ", "đơn", "mã", "vé"]) &&
        !hasAny(tokens, ["voucher", "giảm giá", "khuyến mãi"]))
  );
  if (bookingCode) {
    return { kind: "booking", code: bookingCode };
  }

  const isAfterSales = isAfterSalesQuestion(tokens);
  if (hasBookingPhrase && !isAfterSales && hasAny(tokens, ["tra", "xem", "tìm"])) {
    return { kind: "booking", code: null };
  }

  const flightCode = findFlightCode(message);
  if (flightCode) {
    return { kind: "flight-status", code: flightCode };
  }

  if (isAfterSales || looksLikeWeatherQuestion(message)) {
    return { kind: "none" };
  }

  const mentions = findLocations(message);
  const date = parseTravelDate(message, todayIso);
  const hasDate = date.status !== "none";
  const aboutFlight = mentionsFlight(tokens);
  const hasFullSearch = Boolean(slots.from && slots.to && slots.date);
  const isAnswer =
    slots.awaiting !== null &&
    tokens.length <= MAX_ANSWER_WORDS &&
    (mentions.length > 0 || hasDate);
  const isNewDate =
    hasFullSearch &&
    hasDate &&
    mentions.length === 0 &&
    (aboutFlight || tokens.length <= 4 || hasAny(tokens, ["còn", "thì sao"]));

  if (
    !(aboutFlight && mentions.length > 0) &&
    !isRoute(tokens, mentions) &&
    !isAnswer &&
    !isNewDate
  ) {
    return { kind: "none" };
  }

  const { from, to } = applyLocations(tokens, mentions, slots);
  const rememberedDate = slots.date && slots.date >= todayIso ? slots.date : null;
  const nextDate =
    date.status === "valid" ? date.isoDate : date.status === "none" ? rememberedDate : null;

  if (from && to && from.code === to.code) {
    const retry = slots.awaiting === "from" && mentions.length === 1 ? "from" : "to";
    return {
      kind: "flight-search",
      problem: "same-place",
      slots: {
        from: retry === "from" ? null : from,
        to: retry === "to" ? null : to,
        date: nextDate,
        awaiting: retry
      }
    };
  }

  if (date.status === "invalid" || date.status === "past") {
    return {
      kind: "flight-search",
      problem: date.status === "invalid" ? "invalid-date" : "past-date",
      slots: { from, to, date: null, awaiting: "date" }
    };
  }

  const awaiting = !from ? "from" : !to ? "to" : !nextDate ? "date" : null;
  return {
    kind: "flight-search",
    problem: null,
    slots: { from, to, date: nextDate, awaiting }
  };
}
