import type { SupportMessage } from "@/lib/support-chat-api";

const MESSAGE_PAGE_SIZE = 100;

export function mergeSupportMessages(
  current: SupportMessage[],
  incoming: SupportMessage[]
): SupportMessage[] {
  const known = new Set(current.map((message) => message.id));
  const added = incoming.filter((message) => !known.has(message.id));

  return added.length === 0
    ? current
    : [...current, ...added].sort((first, second) => first.id - second.id);
}

/** Máy chủ trả tối đa 100 tin mỗi lần, nên phải tải tiếp tới khi hết. */
export async function fetchNewMessages(
  fetchPage: (afterId: number) => Promise<SupportMessage[]>,
  afterId: number
): Promise<SupportMessage[]> {
  const messages: SupportMessage[] = [];
  let cursor = afterId;

  while (true) {
    const page = await fetchPage(cursor);
    messages.push(...page);
    const lastId = page.at(-1)?.id ?? cursor;

    if (page.length < MESSAGE_PAGE_SIZE || lastId <= cursor) {
      return messages;
    }
    cursor = lastId;
  }
}

/** Gửi lại cùng một nội dung thì giữ nguyên mã, để máy chủ không lưu thành hai tin. */
export function createMessageIdKeeper() {
  let last: { body: string; id: string } | null = null;

  return {
    clear() {
      last = null;
    },
    idFor(body: string): string {
      if (last?.body !== body) {
        last = { body, id: createUuid() };
      }
      return last.id;
    }
  };
}

// crypto.randomUUID chỉ có trên HTTPS và localhost.
function createUuid(): string {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
