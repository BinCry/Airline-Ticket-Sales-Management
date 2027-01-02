import { describe, expect, it } from "vitest";

import {
  EMPTY_FLIGHT_SLOTS,
  resolveChatIntent,
  type FlightSlots
} from "@/lib/chat-assistant-intent";

const TODAY = "2027-01-02";
const ask = (text: string, slots: FlightSlots = EMPTY_FLIGHT_SLOTS) =>
  resolveChatIntent(text, slots, TODAY);

function askForSlots(text: string, slots?: FlightSlots): FlightSlots {
  const intent = ask(text, slots);
  if (intent.kind !== "flight-search") {
    throw new Error(`Không nhận là tìm chuyến: ${text}`);
  }
  return intent.slots;
}

describe("chat-assistant-intent", () => {
  it.each([
    ["Cho tôi gặp nhân viên", "staff"],
    ["Gặp nhân viên", "staff"],
    ["Tôi muốn nói chuyện với người thật", "staff"],
    ["Kiểm tra mã đặt chỗ MRV5JD", "booking"],
    ["Kiểm tra đơn MRV5JD giúp tôi", "booking"],
    ["Tôi muốn tra cứu mã đặt chỗ", "booking"],
    ["Chuyến AT02270103 có bị trễ không?", "flight-status"],
    ["VN5201", "flight-status"],
    ["chuyen SGN HAN may gio bay", "flight-search"],
    ["Có vé đi Đà Nẵng không?", "flight-search"],
    ["Sài Gòn bay ra Hà Nội", "flight-search"],
    ["Mã giảm giá SALE50 dùng sao?", "none"],
    ["Hoàn vé Sài Gòn Hà Nội", "none"],
    ["Hành lý chuyến Sài Gòn đi Hà Nội bao nhiêu kg?", "none"],
    ["Chuyến bay đi Hà Nội bị trễ thì làm sao?", "none"],
    ["Xem booking để check-in", "none"],
    ["Nhân viên có kiểm tra hành lý không?", "none"],
    ["Đi Đà Nẵng hay Phú Quốc thì hợp?", "none"],
    ["Đà Nẵng, Phú Quốc nơi nào đẹp?", "none"],
    ["Gợi ý đi biển 3 ngày 2 đêm từ TP.HCM", "none"],
    ["Gợi ý cho gia đình ở Đà Nẵng", "none"],
    ["bay gio Da Nang co gi choi", "none"],
    ["Ăn gì gần sân bay Đà Nẵng?", "none"],
    ["Thời tiết Hà Nội ngày mai", "none"]
  ])("%s → %s", (text, kind) => {
    expect(ask(text).kind).toBe(kind);
  });

  it("tách đúng điểm đi, điểm đến và ngày", () => {
    expect(
      ask("Ngày 5/1 có chuyến nào từ Sài Gòn đi Hà Nội, giá bao nhiêu?")
    ).toMatchObject({
      problem: null,
      slots: {
        from: { code: "SGN" },
        to: { code: "HAN" },
        date: "2027-01-05",
        awaiting: null
      }
    });
    expect(askForSlots("bay đến Hà Nội từ Huế ngày mai")).toMatchObject({
      from: { code: "HUI" },
      to: { code: "HAN" }
    });
  });

  it("hỏi từng phần còn thiếu và nhớ phần đã nói", () => {
    const first = askForSlots("Tôi muốn mua vé đi Hà Nội");
    expect(first).toMatchObject({ to: { code: "HAN" }, awaiting: "from" });

    const second = askForSlots("Huế", first);
    expect(second).toMatchObject({ from: { code: "HUI" }, awaiting: "date" });

    const third = askForSlots("mai", second);
    expect(third).toMatchObject({ date: "2027-01-03", awaiting: null });

    expect(askForSlots("còn ngày 6/1 thì sao?", third)).toMatchObject({
      from: { code: "HUI" },
      to: { code: "HAN" },
      date: "2027-01-06"
    });
    expect(askForSlots("Có chuyến về Huế không?", third)).toMatchObject({
      from: { code: "HAN" },
      to: { code: "HUI" }
    });
    expect(ask("Ngày mai ở đó có lễ hội gì vui không bạn?", third).kind).toBe("none");
  });

  it("bỏ ngày đã qua còn nhớ từ hôm trước", () => {
    const slots = { ...askForSlots("SGN đi HAN 5/1"), date: "2027-01-01" };
    expect(askForSlots("chuyến đi Huế", slots)).toMatchObject({ date: null, awaiting: "date" });
  });

  it("báo ngày sai, ngày đã qua và hai điểm trùng nhau", () => {
    expect(ask("SGN đi HAN 31/2")).toMatchObject({
      problem: "invalid-date",
      slots: { awaiting: "date", date: null }
    });
    expect(ask("SGN đi HAN 01/01/2026")).toMatchObject({
      problem: "past-date",
      slots: { awaiting: "date", date: null }
    });
    expect(ask("Sài Gòn đi TP.HCM mai")).toMatchObject({
      problem: "same-place",
      slots: { awaiting: "to", to: null }
    });
  });

  it("lấy đúng mã đặt chỗ và mã chuyến", () => {
    expect(ask("Kiểm tra đơn MRV5JD giúp tôi")).toEqual({ kind: "booking", code: "MRV5JD" });
    expect(ask("Tôi muốn tra cứu mã đặt chỗ")).toEqual({ kind: "booking", code: null });
    expect(ask("VN 5201")).toEqual({ kind: "flight-status", code: "VN5201" });
  });
});
