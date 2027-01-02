import { addDaysToIsoDate } from "@/lib/public-flight-date";

export interface ChatLocation {
  code: string;
  name: string;
}

export interface LocationMention extends ChatLocation {
  /** Vị trí từ đầu tiên và từ ngay sau cụm địa điểm. */
  start: number;
  end: number;
}

export type ParsedDate =
  | { status: "none" }
  | { status: "invalid" }
  | { status: "valid"; isoDate: string }
  | { status: "past"; isoDate: string };

export interface ChatToken {
  raw: string;
  plain: string;
  /** Các ký tự nằm giữa từ trước và từ này. */
  before: string;
}

// Lấy theo các sân bay đã khai báo trong migration. Thêm sân bay mới thì bổ sung tại đây.
const AIRPORTS: { code: string; name: string; aliases: string[] }[] = [
  {
    code: "SGN",
    name: "Thành phố Hồ Chí Minh",
    aliases: ["Hồ Chí Minh", "Sài Gòn", "Saigon", "TP HCM", "TPHCM", "HCM", "Tân Sơn Nhất"]
  },
  { code: "HAN", name: "Hà Nội", aliases: ["Hanoi", "Nội Bài"] },
  { code: "DAD", name: "Đà Nẵng", aliases: ["Danang"] },
  { code: "CXR", name: "Nha Trang", aliases: ["Cam Ranh"] },
  { code: "PQC", name: "Phú Quốc", aliases: [] },
  { code: "HUI", name: "Huế", aliases: ["Phú Bài"] },
  { code: "DLI", name: "Đà Lạt", aliases: ["Liên Khương"] },
  { code: "HPH", name: "Hải Phòng", aliases: ["Cát Bi"] },
  { code: "VCA", name: "Cần Thơ", aliases: [] },
  { code: "VII", name: "Vinh", aliases: [] },
  { code: "THD", name: "Thanh Hóa", aliases: ["Thọ Xuân"] },
  { code: "UIH", name: "Quy Nhơn", aliases: ["Phù Cát"] },
  { code: "TBB", name: "Tuy Hòa", aliases: [] },
  { code: "VCS", name: "Côn Đảo", aliases: [] },
  { code: "VDH", name: "Đồng Hới", aliases: [] },
  { code: "VCL", name: "Chu Lai", aliases: [] },
  { code: "BMV", name: "Buôn Ma Thuột", aliases: [] },
  { code: "PXU", name: "Pleiku", aliases: [] },
  { code: "CAH", name: "Cà Mau", aliases: [] },
  { code: "VKG", name: "Rạch Giá", aliases: [] },
  { code: "DIN", name: "Điện Biên", aliases: ["Điện Biên Phủ"] }
];

const airportByCode = new Map(AIRPORTS.map((airport) => [airport.code, airport]));

function removeMarks(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .normalize("NFC");
}

// "Hoá" và "Hóa" là hai cách đặt dấu của cùng một chữ.
function normalizeWord(value: string): string {
  return value
    .normalize("NFC")
    .toLocaleLowerCase("vi-VN")
    .normalize("NFD")
    .replace(/([ou])([aey])([\u0300\u0301\u0303\u0309\u0323])$/u, "$1$3$2")
    .normalize("NFC");
}

export function tokenizeChatText(text: string): ChatToken[] {
  return Array.from(
    text.normalize("NFC").matchAll(/([^\p{L}\p{N}]*)([\p{L}\p{N}]+)/gu),
    ([, before, raw]) => ({ raw, before, plain: removeMarks(normalizeWord(raw)) })
  );
}

// Từ gõ không dấu so theo dạng không dấu; từ có dấu phải trùng cả dấu ("vịnh" khác "Vinh").
function matchesWord(token: ChatToken, word: string): boolean {
  const typed = normalizeWord(token.raw);
  const expected = normalizeWord(word);

  return typed === token.plain ? typed === removeMarks(expected) : typed === expected;
}

/** Trả vị trí từ đầu tiên của cụm, hoặc -1. */
export function findPhrase(tokens: ChatToken[], phrase: string, from = 0): number {
  const words = tokenizeChatText(phrase).map((token) => token.raw);

  for (let index = from; index + words.length <= tokens.length; index += 1) {
    if (words.every((word, offset) => matchesWord(tokens[index + offset], word))) {
      return index;
    }
  }

  return -1;
}

const locationPhrases = AIRPORTS.flatMap((airport) =>
  [airport.name, ...airport.aliases].map((phrase) => ({
    airport,
    length: tokenizeChatText(phrase).length,
    phrase
  }))
).sort((left, right) => right.length - left.length);

const codeConnectors = new Set(["di", "den", "toi", "ra", "vao"]);

function isLowercaseCodePair(tokens: ChatToken[], index: number): boolean {
  const isCode = (position: number) =>
    airportByCode.has(tokens[position]?.raw.toUpperCase() ?? "");
  const isConnector = (position: number) => codeConnectors.has(tokens[position]?.plain ?? "");

  return (
    isCode(index + 1) ||
    isCode(index - 1) ||
    (isConnector(index + 1) && isCode(index + 2)) ||
    (isConnector(index - 1) && isCode(index - 2))
  );
}

export function findLocations(text: string): LocationMention[] {
  const tokens = tokenizeChatText(text);
  const used = new Set<number>();
  const mentions: LocationMention[] = [];

  function add(code: string, name: string, start: number, end: number) {
    for (let index = start; index < end; index += 1) {
      if (used.has(index)) {
        return;
      }
    }
    for (let index = start; index < end; index += 1) {
      used.add(index);
    }
    mentions.push({ code, name, start, end });
  }

  for (const { airport, length, phrase } of locationPhrases) {
    let start = findPhrase(tokens, phrase);
    while (start >= 0) {
      add(airport.code, airport.name, start, start + length);
      start = findPhrase(tokens, phrase, start + 1);
    }
  }

  tokens.forEach((token, index) => {
    const airport = airportByCode.get(token.raw.toUpperCase());
    // Chữ thường như "han" chỉ là mã khi đứng cạnh một mã khác.
    if (airport && (token.raw === airport.code || isLowercaseCodePair(tokens, index))) {
      add(airport.code, airport.name, index, index + 1);
    }
  });

  return mentions.sort((left, right) => left.start - right.start);
}

function toIsoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

const relativeDays: { phrases: string[]; days: number }[] = [
  { phrases: ["ngày kia", "ngày mốt"], days: 2 },
  { phrases: ["mai"], days: 1 },
  { phrases: ["hôm nay", "sáng nay", "trưa nay", "chiều nay", "tối nay"], days: 0 }
];

export function parseTravelDate(text: string, todayIso: string): ParsedDate {
  const tokens = tokenizeChatText(text);
  const match =
    text.match(/(?<![\d/-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?(?![\d/-])/) ??
    tokens
      .map((token) => token.plain)
      .join(" ")
      .match(/\bngay (\d{1,2}) thang (\d{1,2})(?: nam (\d{4}))?\b/);

  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    if (match[3]) {
      const isoDate = toIsoDate(Number(match[3]), month, day);
      if (!isoDate) {
        return { status: "invalid" };
      }
      return { status: isoDate < todayIso ? "past" : "valid", isoDate };
    }

    // Không ghi năm thì lấy lần gần nhất chưa qua.
    const currentYear = Number(todayIso.slice(0, 4));
    const isoDate = [currentYear, currentYear + 1]
      .map((year) => toIsoDate(year, month, day))
      .find((value) => value !== null && value >= todayIso);
    return isoDate ? { status: "valid", isoDate } : { status: "invalid" };
  }

  const relative = relativeDays.find(({ phrases }) =>
    phrases.some((phrase) => findPhrase(tokens, phrase) >= 0)
  );
  // "mốt" phải có dấu, vì "mot" thường là "một".
  const days = relative?.days ?? (tokens.some((token) => normalizeWord(token.raw) === "mốt") ? 2 : null);

  return days === null
    ? { status: "none" }
    : { status: "valid", isoDate: addDaysToIsoDate(todayIso, days) };
}

const flightCodePattern = /(?<![\p{L}\p{N}])(?:AT ?\d{8}|(?:VN|QC) ?\d{3,4})(?![\p{L}\p{N}])/iu;

export function findFlightCode(text: string): string | null {
  return text.match(flightCodePattern)?.[0].replace(" ", "").toUpperCase() ?? null;
}

const vietnameseSyllable =
  /^(?:ngh|ng|nh|kh|gh|ch|ph|th|tr|qu|gi|[bcdghklmnpqrstvx])?[aeiouy]+(?:ng|nh|ch|[cmnpt])?$/;

export function findBookingCode(text: string, hasBookingPhrase: boolean): string | null {
  const tokens = tokenizeChatText(text);
  const locationIndexes = new Set(
    findLocations(text).flatMap(({ start, end }) =>
      Array.from({ length: end - start }, (_, offset) => start + offset)
    )
  );
  const candidates = tokens
    .map((token, index) => ({ raw: token.raw, index }))
    .filter(
      ({ raw, index }) =>
        /^(?=.*[A-Za-z])[A-Za-z0-9]{6}$/.test(raw) && !locationIndexes.has(index)
    );
  const isDistinct = (raw: string) => /\d/.test(raw) || raw === raw.toUpperCase();

  if (!hasBookingPhrase) {
    const only = tokens.length === 1 ? candidates[0]?.raw : undefined;
    return only && isDistinct(only) && !findFlightCode(only) ? only.toUpperCase() : null;
  }

  const distinct = candidates.find(({ raw }) => isDistinct(raw) && !findFlightCode(raw));
  if (distinct) {
    return distinct.raw.toUpperCase();
  }

  // Mã giống mã chuyến hoặc gõ thường chỉ nhận khi đứng ngay sau cụm đặt chỗ.
  for (const phrase of ["mã đặt chỗ", "PNR"]) {
    const start = findPhrase(tokens, phrase);
    const next = candidates.find(
      ({ index }) => start >= 0 && index === start + tokenizeChatText(phrase).length
    );
    if (next && !vietnameseSyllable.test(next.raw.toLowerCase())) {
      return next.raw.toUpperCase();
    }
  }

  return null;
}
