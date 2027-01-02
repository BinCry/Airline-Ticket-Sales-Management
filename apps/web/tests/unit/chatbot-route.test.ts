import { describe, expect, it } from "vitest";

import { resolveEffectiveMode } from "@/app/api/chatbot/route";

describe("chatbot-route", () => {
  it("giu nguyen che do support voi cau hoi ho tro thong thuong", () => {
    expect(
      resolveEffectiveMode("support", [
        {
          role: "user",
          content: "Tôi muốn mua thêm hành lý ký gửi"
        }
      ])
    ).toBe("support");
  });

  it("tu chuyen sang travel khi nguoi dung hoi thoi tiet", () => {
    expect(
      resolveEffectiveMode("support", [
        {
          role: "user",
          content: "Thời tiết Hà Nội hôm nay thế nào?"
        }
      ])
    ).toBe("travel");
  });

  it.each(["chuyen SGN HAN may gio bay", "Mấy giờ mở quầy check-in?", "bay gio toi can hoan ve"])(
    "không coi câu hỏi giờ giấc là thời tiết: %s",
    (content) => {
      expect(resolveEffectiveMode("support", [{ role: "user", content }])).toBe("support");
    }
  );

  it.each(["thoi tiet Da Nang", "Nhiệt độ ở Huế", "Độ ẩm Hà Nội", "Sức gió ở Nha Trang"])(
    "vẫn nhận câu hỏi thời tiết: %s",
    (content) => {
      expect(resolveEffectiveMode("support", [{ role: "user", content }])).toBe("travel");
    }
  );
});
