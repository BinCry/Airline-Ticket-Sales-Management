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

  it.each(["MRV5JD ạ", "Đây MRV5JD", "của tôi là MRV5JD", "check MRV5JD", "Xem giúp mình MRVQJD"])(
    "nhận mã đặt chỗ trong câu ngắn: %s",
    (text) => {
      expect(ask(text)).toEqual({ kind: "booking", code: text.match(/MRV\wJD/)?.[0] });
    }
  );

  it("nhận mã khi trợ lý vừa hỏi mã đặt chỗ", () => {
    const slots: FlightSlots = { ...EMPTY_FLIGHT_SLOTS, awaiting: "booking" };
    for (const text of ["MRVQJD ạ", "mrvqjd"]) {
      expect(ask(text, slots)).toEqual({ kind: "booking", code: "MRVQJD" });
    }
    expect(ask("SALE50 dùng sao", slots).kind).toBe("none");
    expect(ask("Huế", slots).kind).toBe("none");
  });

  it.each([
    "Hành lý chuyến VN5201 được mấy kg?",
    "Tôi muốn hoàn vé chuyến VN5201",
    "Đổi vé chuyến VN5201 mất phí không?",
    "Hóa đơn chuyến AT02270103",
    "Trả vé Sài Gòn Hà Nội",
    "Chuyến Sài Gòn Hà Nội bị delay có được đền bù không?",
    "Vé Sài Gòn Hà Nội chưa nhận được thì làm sao?",
    "Vé đi Hà Nội được mang bao nhiêu kg",
    "Trẻ em bay đi Hà Nội cần giấy khai sinh không?",
    "Gợi ý lịch trình từ Hà Nội đi Đà Nẵng 3 ngày 2 đêm",
    "Gợi ý du lịch từ Sài Gòn đi Phú Quốc cho gia đình",
    "Từ TP.HCM đi Nha Trang chơi gì 3 ngày?",
    "Lịch trình Huế Đà Nẵng 4 ngày 3 đêm"
  ])("để FAQ hoặc AI trả lời: %s", (text) => {
    expect(ask(text).kind).toBe("none");
  });

  it.each(["Chuyến VN5201 bị hủy à?", "VN5201 có đổi giờ không?", "VN5201 delay không"])(
    "vẫn tra tình trạng chuyến: %s",
    (text) => {
      expect(ask(text).kind).toBe("flight-status");
    }
  );

  it("vẫn tìm vé khi câu có trẻ em hoặc số ngày", () => {
    expect(ask("Vé cho 2 người lớn 1 trẻ em đi Hà Nội").kind).toBe("flight-search");
    expect(ask("Mua vé Sài Gòn đi Đà Nẵng 3 ngày 2 đêm").kind).toBe("flight-search");
  });

  it("hỏi lại khi chưa đọc được ngày", () => {
    const slots = askForSlots("SGN đi HAN");
    for (const text of ["cuối tuần", "tuần sau", "3-4 người"]) {
      expect(ask(text, slots)).toMatchObject({
        kind: "flight-search",
        problem: "unclear-date",
        slots: { awaiting: "date" }
      });
    }
    expect(ask("cảm ơn bạn", slots).kind).toBe("none");
  });

  it("giữ đúng chiều bay trong câu nói tiếp", () => {
    const waiting = askForSlots("vé đi Hà Nội");
    for (const text of ["à nhầm đi Đà Nẵng", "tôi muốn đến Đà Nẵng"]) {
      expect(askForSlots(text, waiting)).toMatchObject({
        from: null,
        to: { code: "DAD" },
        awaiting: "from"
      });
    }
    expect(askForSlots("đi từ Huế", waiting)).toMatchObject({ from: { code: "HUI" } });

    const done = askForSlots("SGN HAN 5/1");
    for (const text of ["vé về 10/1", "về ngày 10/1"]) {
      expect(askForSlots(text, done)).toMatchObject({
        from: { code: "HAN" },
        to: { code: "SGN" },
        date: "2027-01-10"
      });
    }
    expect(ask("Sài Gòn đi Hà Nội 10/1 về 15/1")).toMatchObject({
      hasReturn: true,
      slots: { from: { code: "SGN" }, date: "2027-01-10" }
    });
  });

  it.each([
    ["THANKS", "none"],
    ["xem giúp PLEASE", "none"],
    ["xe buýt từ sân bay Nội Bài về Hà Nội", "none"],
    ["taxi tu Tan Son Nhat ve Sai Gon", "none"],
    ["Có vé máy bay Sài Gòn Hà Nội và thuê xe không?", "flight-search"],
    ["SGN/HAN 10/1", "flight-search"],
    ["sgn/han", "flight-search"],
    ["Đà Nẵng/Phú Quốc nơi nào đẹp?", "none"],
    ["nhân viên hỗ trợ", "staff"],
    ["tôi cần tư vấn", "staff"],
    ["Mình muốn được tư vấn thêm ạ", "staff"],
    ["Số điện thoại hỗ trợ là gì", "staff"],
    ["so dien thoai lien he", "staff"],
    ["Tôi muốn đổi số điện thoại", "none"],
    ["tôi cần tư vấn du lịch Đà Nẵng", "none"]
  ])("lỗi nhỏ sau rà soát: %s → %s", (text, kind) => {
    expect(ask(text).kind).toBe(kind);
  });
});
