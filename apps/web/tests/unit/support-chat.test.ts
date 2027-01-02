import { afterEach, describe, expect, it, vi } from "vitest";

import { parseStreamEvent, parseSupportChatEvent } from "@/lib/realtime-stream";
import { fetchMyConversation, fetchMyMessages, type SupportMessage } from "@/lib/support-chat-api";
import {
  createMessageIdKeeper,
  fetchNewMessages,
  mergeSupportMessages
} from "@/lib/support-chat-messages";

const message = (id: number): SupportMessage => ({
  id,
  body: `Tin ${id}`,
  createdAt: "2027-01-02T10:00:00+07:00",
  senderName: "Lan",
  senderType: "STAFF"
});

const respond = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(status === 204 ? null : JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" }
      })
    )
  );

afterEach(() => vi.unstubAllGlobals());

describe("gộp và tải tin nhắn", () => {
  it("không lặp tin và luôn xếp theo thứ tự lưu", () => {
    const current = [message(1), message(4)];
    expect(mergeSupportMessages(current, [message(3), message(4)]).map(({ id }) => id)).toEqual([1, 3, 4]);
    expect(mergeSupportMessages(current, [message(4)])).toBe(current);
  });

  it("tải tiếp khi nhận đủ 100 tin", async () => {
    const all = Array.from({ length: 230 }, (_, index) => message(index + 1));
    const fetchPage = vi.fn(async (afterId: number) => all.filter(({ id }) => id > afterId).slice(0, 100));

    expect(await fetchNewMessages(fetchPage, 0)).toHaveLength(230);
    expect(fetchPage.mock.calls.map(([afterId]) => afterId)).toEqual([0, 100, 200]);
  });

  it("giữ mã khi gửi lại cùng nội dung và đổi mã cho tin khác", () => {
    const keeper = createMessageIdKeeper();
    const first = keeper.idFor("Xin chào");
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(keeper.idFor("Xin chào")).toBe(first);
    expect(keeper.idFor("Tin khác")).not.toBe(first);

    const second = keeper.idFor("Xin chào");
    keeper.clear();
    expect(keeper.idFor("Xin chào")).not.toBe(second);
  });
});

describe("dữ liệu từ máy chủ", () => {
  it("nhận 204 là chưa có cuộc trò chuyện", async () => {
    respond(null, 204);
    expect(await fetchMyConversation("token")).toBeUndefined();
  });

  it("từ chối dữ liệu sai dạng", async () => {
    respond({ id: 1, status: "LẠ", unreadCount: 0, createdAt: "x" });
    await expect(fetchMyConversation("token")).rejects.toThrow("không hợp lệ");
    respond([{ id: "1" }]);
    await expect(fetchMyMessages("token", 0)).rejects.toThrow("không hợp lệ");
  });
});

describe("sự kiện từ luồng thông báo", () => {
  it("đọc được cả dạng có và không có dấu cách", () => {
    expect(parseStreamEvent("event:notification\ndata:12")).toEqual({ name: "notification", data: "12" });
    expect(parseStreamEvent("event: notification\ndata: 12")).toEqual({ name: "notification", data: "12" });
    expect(parseStreamEvent(":heartbeat")).toEqual({ name: "message", data: "" });
  });

  it("bỏ qua sự kiện chat sai dạng", () => {
    expect(parseSupportChatEvent('{"conversationId":5,"kind":"MESSAGE"}')).toEqual({
      conversationId: 5,
      kind: "MESSAGE"
    });
    expect(parseSupportChatEvent('{"conversationId":"5","kind":"MESSAGE"}')).toBeUndefined();
    expect(parseSupportChatEvent("hỏng")).toBeUndefined();
  });
});
