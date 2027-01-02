import { beforeEach, describe, expect, it } from "vitest";

import { EMPTY_FLIGHT_SLOTS } from "@/lib/chat-assistant-intent";
import {
  CHAT_STORAGE_KEY,
  clearConversation,
  loadConversation,
  saveConversation,
  type StoredChatMessage,
  type StoredConversation
} from "@/lib/chat-assistant-storage";

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value)
  };
}

const message = (id: string, extra: Partial<StoredChatMessage> = {}): StoredChatMessage => ({
  id,
  role: "user",
  content: `Tin ${id}`,
  ...extra
});

const conversation = (support: StoredChatMessage[]): StoredConversation => ({
  messagesByMode: { support, travel: [message("t")] },
  slotsByMode: { support: EMPTY_FLIGHT_SLOTS, travel: EMPTY_FLIGHT_SLOTS }
});

describe("chat-assistant-storage", () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createStorage();
  });

  it("đọc lại đúng nội dung của cùng người dùng", () => {
    const value = conversation([
      message("1", {
        isPrivate: true,
        actions: [
          { href: "/manage-booking", label: "Mở" },
          { prompt: "Gặp nhân viên", label: "Gặp nhân viên" }
        ],
        booking: {
          code: "MRV5JD",
          statusLabel: "Đã xuất vé",
          totalAmount: 1,
          segments: [{ code: "AT01270105", route: "A → B", departureLabel: "05:45" }]
        },
        flights: [
          {
            flightId: 1,
            code: "AT01270105",
            departureTime: "05:45",
            arrivalTime: "07:55",
            price: 1,
            seatsLeft: 0,
            href: null
          }
        ]
      })
    ]);
    saveConversation(storage, 7, value);
    expect(loadConversation(storage, 7)).toEqual(value);
  });

  it.each([8, null])("xóa nội dung khi người dùng 7 đổi thành %s", (userId) => {
    saveConversation(storage, 7, conversation([message("1")]));
    expect(loadConversation(storage, userId)).toBeNull();
    expect(storage.getItem(CHAT_STORAGE_KEY)).toBeNull();
  });

  it("giữ nội dung khi khách vừa đăng nhập", () => {
    const value = conversation([message("1")]);
    saveConversation(storage, null, value);
    expect(loadConversation(storage, 7)).toEqual(value);
  });

  it("không lưu tin đang chờ và chỉ giữ 40 tin cuối", () => {
    const messages = Array.from({ length: 45 }, (_, index) => message(String(index)));
    saveConversation(storage, null, conversation([...messages, message("cho", { pending: true })]));
    const support = loadConversation(storage, null)?.messagesByMode.support ?? [];
    expect(support).toHaveLength(40);
    expect(support[0].id).toBe("5");
    expect(support.at(-1)?.id).toBe("44");
  });

  it.each([
    ["JSON hỏng", "{"],
    ["sai cấu trúc", JSON.stringify({ userId: null, messagesByMode: { support: "x" } })],
    ["null", "null"]
  ])("bỏ dữ liệu %s", (_name, raw) => {
    storage.setItem(CHAT_STORAGE_KEY, raw);
    expect(loadConversation(storage, null)).toBeNull();
  });

  it.each(["javascript:alert(1)", "https://example.com", "//example.com"])(
    "bỏ dữ liệu có liên kết lạ %s",
    (href) => {
      saveConversation(
        storage,
        null,
        conversation([message("1", { actions: [{ href, label: "Mở" }] })])
      );
      expect(loadConversation(storage, null)).toBeNull();
    }
  );

  it("không ném lỗi khi trình duyệt chặn lưu trữ", () => {
    const blocked = createStorage();
    const fail = () => {
      throw new Error("bị chặn");
    };
    blocked.getItem = fail;
    blocked.setItem = fail;
    blocked.removeItem = fail;

    for (const target of [undefined, blocked]) {
      expect(() => saveConversation(target, null, conversation([]))).not.toThrow();
      expect(loadConversation(target, null)).toBeNull();
      expect(() => clearConversation(target)).not.toThrow();
    }
  });

  it("giữ trạng thái đang chờ mã đặt chỗ", () => {
    const value = conversation([message("1")]);
    value.slotsByMode.support = { ...EMPTY_FLIGHT_SLOTS, awaiting: "booking" };
    saveConversation(storage, null, value);
    expect(loadConversation(storage, null)).toEqual(value);
  });
});
