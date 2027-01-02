import {
  findBookingCode,
  findFlightCode,
  findLocations,
  findPhrase,
  isCommonWord,
  looksLikeGeneratedCode,
  mentionsReturnTrip,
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
  awaiting: "from" | "to" | "date" | "booking" | null;
}

export const EMPTY_FLIGHT_SLOTS: FlightSlots = {
  from: null,
  to: null,
  date: null,
  awaiting: null
};

export type FlightSearchProblem = "invalid-date" | "past-date" | "same-place" | "unclear-date";

export type ChatIntent =
  | { kind: "staff" }
  | { kind: "booking"; code: string | null }
  | { kind: "flight-status"; code: string }
  | {
      kind: "flight-search";
      slots: FlightSlots;
      problem: FlightSearchProblem | null;
      /** Khách nói cả chiều về, trong khi trợ lý chỉ tìm chiều đi. */
      hasReturn?: boolean;
    }
  | { kind: "none" };

// Câu trả lời cho phần đang hỏi thường ngắn; câu dài hơn được xét như câu hỏi mới.
const MAX_ANSWER_WORDS = 8;

function hasAny(tokens: ChatToken[], phrases: string[]): boolean {
  return phrases.some((phrase) => findPhrase(tokens, phrase) >= 0);
}

function isStaffRequest(tokens: ChatToken[]): boolean {
  if (
    hasAny(tokens, [
      "người thật",
      "tổng đài",
      "hotline",
      "tư vấn viên",
      "nhân viên hỗ trợ",
      "nhân viên tư vấn",
      "số điện thoại hỗ trợ",
      "số điện thoại liên hệ"
    ])
  ) {
    return true;
  }

  // "tôi cần tư vấn" là muốn gặp người; "tư vấn du lịch Đà Nẵng" thì không.
  const advice = findPhrase(tokens, "tư vấn");
  const fillers = new Set(["them", "voi", "a", "nhe", "giup", "minh", "toi", "em"]);
  if (advice >= 0 && tokens.slice(advice + 2).every((token) => fillers.has(token.plain))) {
    return true;
  }

  return (
    hasAny(tokens, ["nhân viên"]) &&
    (tokens.length === 2 ||
      hasAny(tokens, ["gặp", "nói chuyện", "liên hệ", "chat", "gọi", "kết nối"]))
  );
}

// Hỏi về tình trạng: có mã chuyến thì tra chuyến đó.
const disruptionPhrases = ["hủy", "trễ", "delay", "lỡ chuyến", "tình trạng"];

// Hỏi về dịch vụ hoặc vé đã mua: để FAQ trả lời, kể cả khi có mã chuyến.
const servicePhrases = [
  "hoàn",
  "dời",
  "hành lý",
  "ký gửi",
  "xách tay",
  "mang",
  "kg",
  "check in",
  "checkin",
  "thủ tục",
  "thanh toán",
  "voucher",
  "email",
  "hóa đơn",
  "giấy",
  "đền bù",
  "bồi thường",
  "chưa nhận",
  "suất ăn",
  "chọn ghế"
];

function isServiceQuestion(tokens: ChatToken[]): boolean {
  const change = findPhrase(tokens, "đổi");

  return (
    hasAny(tokens, servicePhrases) ||
    (change >= 0 && !hasAny(tokens, ["đổi giờ", "đổi cổng", "đổi cửa"])) ||
    // "tra ve" không dấu có thể là "tra vé" nên chỉ nhận khi có dấu.
    tokens.some((token) => token.raw.toLocaleLowerCase("vi-VN") === "trả")
  );
}

// "Gợi ý lịch trình Huế Đà Nẵng 3 ngày 2 đêm" là hỏi du lịch, trừ khi khách nhắc tới vé.
function isTripPlanning(tokens: ChatToken[]): boolean {
  const plainText = tokens.map((token) => token.plain).join(" ");
  const hasCue =
    hasAny(tokens, ["gợi ý", "du lịch", "lịch trình", "chơi", "ăn gì", "ở đâu"]) ||
    /\b\d+ ngay \d+ dem\b/.test(plainText);

  return hasCue && !hasAny(tokens, ["vé", "chuyến bay", "lịch bay"]);
}

// Xe và tàu từ sân bay không có trong dữ liệu chuyến bay.
function isGroundTransport(tokens: ChatToken[]): boolean {
  return (
    hasAny(tokens, ["xe buýt", "xe bus", "xe ôm", "thuê xe", "đưa đón", "taxi", "grab", "tàu hỏa"]) &&
    !hasAny(tokens, ["vé máy bay", "chuyến bay", "lịch bay"])
  );
}

// "về" phải có dấu, vì "ve" cũng là "vé".
function isReturnLeg(tokens: ChatToken[]): boolean {
  return tokens.some((token) => token.raw.toLocaleLowerCase("vi-VN") === "về");
}

function mentionsVagueDate(tokens: ChatToken[]): boolean {
  return (
    hasAny(tokens, ["ngày", "tuần", "tháng", "tết", "lễ"]) ||
    tokens.some((token) => /^\d+$/.test(token.raw))
  );
}

function findRequestedBookingCode(
  message: string,
  tokens: ChatToken[],
  hasBookingPhrase: boolean,
  isAwaitingCode: boolean
): string | null {
  const isShort = tokens.length <= MAX_ANSWER_WORDS;
  const isPromotion = hasAny(tokens, [
    "voucher",
    "giảm giá",
    "khuyến mãi",
    "ưu đãi",
    "áp",
    "dùng",
    "nhập"
  ]);
  const hasCue =
    hasBookingPhrase ||
    (!isPromotion &&
      ((isAwaitingCode && isShort) || hasAny(tokens, ["đặt chỗ", "đơn", "mã", "vé"])));
  const code = findBookingCode(message, hasCue);

  if (code || isPromotion || !isShort) {
    return code;
  }

  // Khách trả lời "mrvqjd" ngay sau khi được hỏi mã.
  if (isAwaitingCode && tokens.length === 1) {
    const typed = tokens[0].raw.toUpperCase();
    return looksLikeGeneratedCode(typed) && !isCommonWord(typed) ? typed : null;
  }

  const isLookup = hasAny(tokens, ["xem", "kiểm tra", "check", "tra", "tìm"]);
  return (
    tokens.find(
      ({ raw }) =>
        looksLikeGeneratedCode(raw) &&
        !isCommonWord(raw) &&
        !findFlightCode(raw) &&
        (/\d/.test(raw) || isLookup)
    )?.raw ?? null
  );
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
  const isAirportCode = ({ code, start }: LocationMention) =>
    tokens[start].raw.toUpperCase() === code;
  // "SGN/HAN" là chặng bay, còn "Đà Nẵng/Phú Quốc" là liệt kê.
  const separators = isAirportCode(first) && isAirportCode(second) ? /[,;&+]/ : /[,;/&+]/;
  if (separators.test(tokens[second.start].before) || between.length > 3) {
    return false;
  }

  return between.length === 0 || hasAny(between, ["đi", "đến", "tới", "ra", "vào", "về"]);
}

function isPrecededBy(
  tokens: ChatToken[],
  mention: LocationMention,
  words: string[]
): boolean {
  let index = mention.start - 1;
  while (["san", "bay", "thanh", "pho", "tp"].includes(tokens[index]?.plain ?? "")) {
    index -= 1;
  }

  const previous = tokens[index];
  return previous !== undefined && words.some((word) => findPhrase([previous], word) === 0);
}

function isOrigin(tokens: ChatToken[], mention: LocationMention): boolean {
  return isPrecededBy(tokens, mention, ["từ"]);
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
    return slots.awaiting === null && isReturnLeg(tokens)
      ? { from: slots.to, to: slots.from }
      : { from: slots.from, to: slots.to };
  }

  if (second) {
    return isOrigin(tokens, second) && !isOrigin(tokens, first)
      ? { from: toLocation(second), to: toLocation(first) }
      : { from: toLocation(first), to: toLocation(second) };
  }

  const location = toLocation(first);
  const isDestination = isPrecededBy(tokens, first, ["đi", "đến", "tới", "về"]);
  if (isOrigin(tokens, first) || (slots.awaiting === "from" && !isDestination)) {
    return { from: location, to: slots.to };
  }

  // "Có chuyến về Huế không?" sau khi vừa tìm Huế đi Hà Nội là hỏi chiều ngược lại.
  const isReturn = slots.awaiting === null && slots.from?.code === location.code && slots.to;
  return { from: isReturn ? slots.to : slots.from, to: location };
}

export function resolveChatIntent(
  message: string,
  savedSlots: FlightSlots,
  todayIso: string
): ChatIntent {
  const tokens = tokenizeChatText(message);

  if (isStaffRequest(tokens)) {
    return { kind: "staff" };
  }

  const isAwaitingCode = savedSlots.awaiting === "booking";
  const slots: FlightSlots = isAwaitingCode ? { ...savedSlots, awaiting: null } : savedSlots;
  const hasBookingPhrase = hasAny(tokens, ["mã đặt chỗ", "booking", "PNR"]);
  const bookingCode = findRequestedBookingCode(message, tokens, hasBookingPhrase, isAwaitingCode);
  if (bookingCode) {
    return { kind: "booking", code: bookingCode };
  }

  const isService = isServiceQuestion(tokens);
  const isAfterSales = isService || hasAny(tokens, disruptionPhrases);
  if (hasBookingPhrase && !isAfterSales && hasAny(tokens, ["tra", "xem", "tìm"])) {
    return { kind: "booking", code: null };
  }

  const flightCode = findFlightCode(message);
  if (flightCode && !isService) {
    return { kind: "flight-status", code: flightCode };
  }

  if (
    isAfterSales ||
    looksLikeWeatherQuestion(message) ||
    isTripPlanning(tokens) ||
    isGroundTransport(tokens)
  ) {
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
    (aboutFlight || tokens.length <= 4 || isReturnLeg(tokens) || hasAny(tokens, ["còn", "thì sao"]));

  if (
    slots.awaiting === "date" &&
    !hasDate &&
    mentions.length === 0 &&
    tokens.length <= MAX_ANSWER_WORDS &&
    mentionsVagueDate(tokens)
  ) {
    return { kind: "flight-search", problem: "unclear-date", slots };
  }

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
    hasReturn: mentionsReturnTrip(message),
    slots: { from, to, date: nextDate, awaiting }
  };
}
