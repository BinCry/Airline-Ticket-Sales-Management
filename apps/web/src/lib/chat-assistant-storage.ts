import type { FlightSlots } from "@/lib/chat-assistant-intent";
import {
  chatbotModeOrder,
  type ChatAuthor,
  type ChatBookingCard,
  type ChatFlightCard,
  type ChatMode,
  type ChatWidgetAction
} from "@/lib/chatbot-shared";

export interface StoredChatMessage {
  actions?: ChatWidgetAction[];
  booking?: ChatBookingCard;
  content: string;
  flights?: ChatFlightCard[];
  id: string;
  isPrivate?: boolean;
  pending?: boolean;
  role: ChatAuthor;
}

export interface StoredConversation {
  messagesByMode: Record<ChatMode, StoredChatMessage[]>;
  slotsByMode: Record<ChatMode, FlightSlots>;
}

export const CHAT_STORAGE_KEY = "qlvmb.chat.assistant.v1";

const MAX_STORED_MESSAGES = 40;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasStrings(value: UnknownRecord, ...keys: string[]): boolean {
  return keys.every((key) => typeof value[key] === "string");
}

// Chỉ nhận liên kết trong trang, gọi điện và email để dữ liệu bị sửa không dẫn khách đi nơi khác.
function isSafeHref(value: unknown): boolean {
  return typeof value === "string" && /^(?:\/(?![/\\])|tel:|mailto:)/.test(value);
}

function isAction(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasStrings(value, "label") &&
    ("href" in value
      ? isSafeHref(value.href)
      : value.openStaff === true || typeof value.prompt === "string")
  );
}

function isFlightCard(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasStrings(value, "code", "departureTime", "arrivalTime") &&
    ["flightId", "price", "seatsLeft"].every((key) => typeof value[key] === "number") &&
    (value.href === null || isSafeHref(value.href))
  );
}

function isBookingCard(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasStrings(value, "code", "statusLabel") &&
    typeof value.totalAmount === "number" &&
    Array.isArray(value.segments) &&
    value.segments.every(
      (segment) => isRecord(segment) && hasStrings(segment, "code", "route", "departureLabel")
    )
  );
}

function isOptionalList(value: unknown, isItem: (item: unknown) => boolean): boolean {
  return value === undefined || (Array.isArray(value) && value.every(isItem));
}

function isMessage(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasStrings(value, "id", "content") &&
    (value.role === "user" || value.role === "assistant") &&
    isOptionalList(value.actions, isAction) &&
    isOptionalList(value.flights, isFlightCard) &&
    (value.booking === undefined || isBookingCard(value.booking))
  );
}

function isSlots(value: unknown): boolean {
  const isLocation = (location: unknown) =>
    location === null || (isRecord(location) && hasStrings(location, "code", "name"));

  return (
    isRecord(value) &&
    isLocation(value.from) &&
    isLocation(value.to) &&
    (value.date === null || typeof value.date === "string") &&
    [null, "from", "to", "date", "booking"].includes(value.awaiting as string | null)
  );
}

function isStoredConversation(
  value: unknown
): value is StoredConversation & { userId: number | null } {
  if (!isRecord(value) || !isRecord(value.messagesByMode) || !isRecord(value.slotsByMode)) {
    return false;
  }

  const { messagesByMode, slotsByMode, userId } = value;
  return (
    (userId === null || typeof userId === "number") &&
    chatbotModeOrder.every((mode) => {
      const messages = messagesByMode[mode];
      return Array.isArray(messages) && messages.every(isMessage) && isSlots(slotsByMode[mode]);
    })
  );
}

export function clearConversation(storage: Storage | undefined): void {
  try {
    storage?.removeItem(CHAT_STORAGE_KEY);
  } catch {
    // Trình duyệt chặn lưu trữ thì không có gì để xóa.
  }
}

export function loadConversation(
  storage: Storage | undefined,
  userId: number | null
): StoredConversation | null {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(CHAT_STORAGE_KEY) ?? "null");

    if (!isStoredConversation(stored)) {
      return null;
    }

    // Nội dung của người đã đăng nhập không được hiện cho người khác.
    if (stored.userId !== null && stored.userId !== userId) {
      clearConversation(storage);
      return null;
    }

    return { messagesByMode: stored.messagesByMode, slotsByMode: stored.slotsByMode };
  } catch {
    return null;
  }
}

export function saveConversation(
  storage: Storage | undefined,
  userId: number | null,
  value: StoredConversation
): void {
  const keepRecent = (messages: StoredChatMessage[]) =>
    messages.filter((message) => !message.pending).slice(-MAX_STORED_MESSAGES);

  try {
    storage?.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify({
        userId,
        messagesByMode: {
          support: keepRecent(value.messagesByMode.support),
          travel: keepRecent(value.messagesByMode.travel)
        },
        slotsByMode: value.slotsByMode
      })
    );
  } catch {
    // Không lưu được thì cuộc trò chuyện chỉ còn trong trang hiện tại.
  }
}
