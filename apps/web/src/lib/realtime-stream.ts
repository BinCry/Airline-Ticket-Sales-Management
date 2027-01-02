export const SUPPORT_CHAT_EVENT = "airline-support-chat";

/** Không có chi tiết nghĩa là vừa nối lại luồng, cần tải lại. */
export interface SupportChatEventDetail {
  conversationId: number;
  kind: "MESSAGE" | "UPDATE";
}

// Máy chủ có thể gửi "event:ten" hoặc "event: ten"; cả hai đều đúng chuẩn SSE.
export function parseStreamEvent(block: string): { data: string; name: string } {
  let name = "message";
  const data: string[] = [];

  for (const line of block.split("\n")) {
    const match = /^(event|data):\s?(.*)$/.exec(line);

    if (match?.[1] === "event") {
      name = match[2].trim();
    } else if (match) {
      data.push(match[2]);
    }
  }

  return { data: data.join("\n"), name };
}

export function parseSupportChatEvent(data: string): SupportChatEventDetail | undefined {
  try {
    const value = JSON.parse(data) as Partial<SupportChatEventDetail> | null;

    return typeof value?.conversationId === "number" &&
      (value.kind === "MESSAGE" || value.kind === "UPDATE")
      ? { conversationId: value.conversationId, kind: value.kind }
      : undefined;
  } catch {
    return undefined;
  }
}
