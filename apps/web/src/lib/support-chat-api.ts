import { ApiClientError, requestApi, type ApiRequestOptions } from "@/lib/api-client";

export const SUPPORT_MESSAGE_MAX_LENGTH = 2000;
export const SUPPORT_CHAT_REFRESH_MS = 20_000;

export type SupportSender = "CUSTOMER" | "STAFF" | "SYSTEM";
export type SupportConversationStatus = "WAITING" | "ACTIVE" | "CLOSED";
export type StaffConversationView = "waiting" | "mine" | "all" | "closed";

export interface SupportMessage {
  body: string;
  createdAt: string;
  id: number;
  senderName: string | null;
  senderType: SupportSender;
}

export interface CustomerConversation {
  bookingCode: string | null;
  closedAt: string | null;
  closedBy: "CUSTOMER" | "STAFF" | "SYSTEM" | null;
  createdAt: string;
  id: number;
  staffName: string | null;
  status: SupportConversationStatus;
  unreadCount: number;
}

export interface StaffConversation extends CustomerConversation {
  assignedStaffId: number | null;
  assignedToMe: boolean;
  customerEmail: string;
  customerName: string;
  lastMessageAt: string;
  lastMessagePreview: string;
}

export interface StaffConversationPage {
  items: StaffConversation[];
  mineCount: number;
  page: number;
  totalItems: number;
  totalPages: number;
  waitingCount: number;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasTypes(value: UnknownRecord, type: "number" | "string", ...keys: string[]): boolean {
  return keys.every((key) => typeof value[key] === type);
}

function isMessage(value: unknown): value is SupportMessage {
  return (
    isRecord(value) &&
    hasTypes(value, "number", "id") &&
    hasTypes(value, "string", "body", "createdAt", "senderType")
  );
}

function isConversation(value: unknown): value is CustomerConversation {
  return (
    isRecord(value) &&
    hasTypes(value, "number", "id", "unreadCount") &&
    hasTypes(value, "string", "createdAt") &&
    ["WAITING", "ACTIVE", "CLOSED"].includes(value.status as string)
  );
}

function isStaffConversation(value: unknown): value is StaffConversation {
  return (
    isConversation(value) &&
    hasTypes(
      value as unknown as UnknownRecord,
      "string",
      "customerName",
      "customerEmail",
      "lastMessagePreview",
      "lastMessageAt"
    )
  );
}

function isStaffPage(value: unknown): value is StaffConversationPage {
  return (
    isRecord(value) &&
    hasTypes(value, "number", "page", "totalPages", "totalItems", "waitingCount", "mineCount") &&
    Array.isArray(value.items) &&
    value.items.every(isStaffConversation)
  );
}

const isMessageList = (value: unknown): value is SupportMessage[] =>
  Array.isArray(value) && value.every(isMessage);

// Lỗi chat được hiện ngay trong khung chat, nên không bật thêm thông báo nổi.
async function request<T>(
  path: string,
  accessToken: string,
  isValid: (value: unknown) => value is T,
  options: ApiRequestOptions = {}
): Promise<T> {
  const payload = await requestApi<unknown>(path, {
    fallbackMessage: "Chưa kết nối được với chat nhân viên.",
    ...options,
    accessToken,
    showErrorToast: false
  });

  if (!isValid(payload)) {
    throw new ApiClientError("Dữ liệu trò chuyện trả về không hợp lệ.", 500);
  }

  return payload;
}

const isEmpty = (value: unknown): value is undefined => value === undefined;
const post = (json?: unknown): ApiRequestOptions => ({ method: "POST", json });

const MY_CHAT = "/api/me/support-chat";
const STAFF_CHAT = "/api/backoffice/support/conversations";

/** undefined: khách chưa từng trò chuyện với nhân viên. */
export function fetchMyConversation(accessToken: string) {
  return request(
    MY_CHAT,
    accessToken,
    (value): value is CustomerConversation | undefined => isEmpty(value) || isConversation(value)
  );
}

export function startMyConversation(
  accessToken: string,
  input: { bookingCode: string | null; clientMessageId: string; message: string }
) {
  return request(MY_CHAT, accessToken, isConversation, post(input));
}

export function fetchMyMessages(accessToken: string, afterId: number) {
  return request(`${MY_CHAT}/messages?afterId=${afterId}`, accessToken, isMessageList);
}

export function sendMyMessage(accessToken: string, body: string, clientMessageId: string) {
  return request(`${MY_CHAT}/messages`, accessToken, isMessage, post({ body, clientMessageId }));
}

export function markMyMessagesRead(accessToken: string, lastMessageId: number) {
  return request(`${MY_CHAT}/read`, accessToken, isEmpty, post({ lastMessageId }));
}

export function closeMyConversation(accessToken: string) {
  return request(`${MY_CHAT}/close`, accessToken, isConversation, post());
}

export function fetchStaffConversations(
  accessToken: string,
  view: StaffConversationView,
  page: number
) {
  return request(`${STAFF_CHAT}?view=${view}&page=${page}`, accessToken, isStaffPage);
}

export function fetchStaffConversation(accessToken: string, id: number) {
  return request(`${STAFF_CHAT}/${id}`, accessToken, isStaffConversation);
}

export function fetchStaffMessages(accessToken: string, id: number, afterId: number) {
  return request(`${STAFF_CHAT}/${id}/messages?afterId=${afterId}`, accessToken, isMessageList);
}

export function claimStaffConversation(accessToken: string, id: number, takeover: boolean) {
  return request(`${STAFF_CHAT}/${id}/claim`, accessToken, isStaffConversation, post({ takeover }));
}

export function releaseStaffConversation(accessToken: string, id: number) {
  return request(`${STAFF_CHAT}/${id}/release`, accessToken, isStaffConversation, post());
}

export function closeStaffConversation(accessToken: string, id: number) {
  return request(`${STAFF_CHAT}/${id}/close`, accessToken, isStaffConversation, post());
}

export function sendStaffMessage(
  accessToken: string,
  id: number,
  body: string,
  clientMessageId: string
) {
  return request(
    `${STAFF_CHAT}/${id}/messages`,
    accessToken,
    isMessage,
    post({ body, clientMessageId })
  );
}

export function markStaffMessagesRead(accessToken: string, id: number, lastMessageId: number) {
  return request(`${STAFF_CHAT}/${id}/read`, accessToken, isEmpty, post({ lastMessageId }));
}
