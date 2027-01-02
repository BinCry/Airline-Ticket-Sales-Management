import { describe, expect, it } from "vitest";

import {
  buildOutboundMessages,
  buildPendingLabel,
  findQuestionForStaff,
  resolveRequestMode
} from "@/components/chatbot-widget";

describe("chatbot-widget", () => {
  it("hien nhan cho thoi tiet khi cau hoi la thoi tiet", () => {
    expect(buildPendingLabel("travel", "Thời tiết ở Hải Phòng")).toBe(
      "AI đang kiểm tra thời tiết..."
    );
  });

  it("giu nhan cho goi y diem den voi cau hoi du lich", () => {
    expect(buildPendingLabel("travel", "Gợi ý đi biển cuối tuần")).toBe(
      "AI đang gợi ý điểm đến..."
    );
  });

  it("tu dong chuyen ve che do travel khi cau hoi la thoi tiet", () => {
    expect(resolveRequestMode("support", "Nhiệt độ ở Nha Trang")).toBe("travel");
  });

  it("không gửi tin riêng tư và tin đang chờ ra ngoài", () => {
    expect(
      buildOutboundMessages([
        { id: "1", role: "user", content: "Câu một" },
        { id: "2", role: "user", content: "MRV5JD", isPrivate: true },
        { id: "3", role: "assistant", content: "Đặt chỗ MRV5JD", isPrivate: true },
        { id: "4", role: "assistant", content: "Đang xem...", pending: true },
        { id: "5", role: "user", content: "Câu hai" }
      ])
    ).toEqual([
      { role: "user", content: "Câu một" },
      { role: "user", content: "Câu hai" }
    ]);
  });

  it("che mã đặt chỗ còn sót trước khi gửi", () => {
    expect(buildOutboundMessages([{ id: "1", role: "user", content: "MRVQJD ạ" }])).toEqual([
      { role: "user", content: "[mã đặt chỗ] ạ" }
    ]);
  });
});

describe("điền sẵn câu hỏi cho nhân viên", () => {
  const user = (content: string) => ({ id: content, content, role: "user" as const });

  it("lấy câu hỏi gần nhất, bỏ câu xin gặp nhân viên", () => {
    expect(findQuestionForStaff([user("Vé này hoàn thế nào?"), user("Cho tôi gặp nhân viên")])).toBe(
      "Vé này hoàn thế nào?"
    );
    expect(findQuestionForStaff([user("Gặp nhân viên")])).toBe("");
  });
});
