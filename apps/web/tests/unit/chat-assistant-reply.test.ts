import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchFlightSearch: vi.fn(),
  fetchFlightStatus: vi.fn(),
  fetchManageBooking: vi.fn()
}));

vi.mock("@/lib/flight-search-api", async (original) => ({
  ...(await original<object>()),
  fetchFlightSearch: api.fetchFlightSearch
}));
vi.mock("@/lib/flight-status-api", async (original) => ({
  ...(await original<object>()),
  fetchFlightStatus: api.fetchFlightStatus
}));
vi.mock("@/lib/manage-booking-api", () => ({ fetchManageBooking: api.fetchManageBooking }));

import { ApiClientError } from "@/lib/api-client";
import type { AuthSession } from "@/lib/auth-session";
import { EMPTY_FLIGHT_SLOTS, type FlightSlots } from "@/lib/chat-assistant-intent";
import { buildAssistantReply } from "@/lib/chat-assistant-reply";

const SGN = { code: "SGN", name: "Thành phố Hồ Chí Minh" };
const HAN = { code: "HAN", name: "Hà Nội" };
const ready: FlightSlots = { from: SGN, to: HAN, date: "2027-01-05", awaiting: null };
const searchPath =
  "/search?from=SGN&to=HAN&departureDate=2027-01-05&tripType=one_way&adultCount=1&childCount=0&infantCount=0";

function fare(price: number, seatsLeft: number) {
  return { inventoryId: price, fareFamily: "pho_thong_tiet_kiem", title: "Hạng", price, seatsLeft, totalSeats: 200 };
}

function flight(flightId: number, fares = [fare(5000, 120), fare(10000, 36), fare(15000, 0)]) {
  return {
    flightId,
    code: `AT0${flightId}270105`,
    from: SGN.name,
    to: HAN.name,
    originCode: "SGN",
    destinationCode: "HAN",
    departureAt: "2027-01-05T05:45:00+07:00",
    arrivalAt: "2027-01-05T07:55:00+07:00",
    departureTime: "05:45",
    arrivalTime: "07:55",
    duration: "2g 10p",
    status: "scheduled",
    baseFare: 4000,
    fares
  };
}

function session(permissions = ["customer.self_service"]): AuthSession {
  return {
    accessToken: "token-thu",
    refreshToken: "r",
    tokenType: "Bearer",
    accessTokenExpiresAt: "2099-01-01T00:00:00Z",
    user: {
      id: 7,
      email: "khach@example.com",
      displayName: "Khách",
      phone: null,
      avatarUrl: null,
      emailVerified: true,
      roles: ["customer"],
      permissions
    }
  };
}

const booking = {
  bookingCode: "MRV5JD",
  status: "ticketed",
  paymentStatus: "paid",
  contact: { fullName: "Trần Quốc Bảo", email: "lienhe@example.com", phone: "0900000000" },
  passengers: [{ fullName: "Trần Quốc Bảo" }],
  segments: [
    { code: "AT01270105", from: SGN.name, to: HAN.name, departureAt: "2027-01-05T05:45:00+07:00" }
  ],
  priceSummary: { totalAmount: 1490000 }
};

const search = (slots: FlightSlots, problem: "invalid-date" | "past-date" | "same-place" | null = null) =>
  buildAssistantReply(
    { kind: "flight-search", slots, problem },
    { slots: EMPTY_FLIGHT_SLOTS, session: null }
  );
const status = () =>
  buildAssistantReply(
    { kind: "flight-status", code: "AT02270103" },
    { slots: ready, session: null }
  );
const lookUp = (currentSession: AuthSession | null, code: string | null = "MRV5JD") =>
  buildAssistantReply({ kind: "booking", code }, { slots: ready, session: currentSession });
const hrefs = (actions: { label: string }[] | undefined) =>
  (actions ?? []).map((action) => ("href" in action ? action.href : null));

describe("chat-assistant-reply", () => {
  beforeEach(() => Object.values(api).forEach((mock) => mock.mockReset()));
  afterEach(() => vi.useRealTimers());

  it("hiện tối đa 3 chuyến và dẫn sang trang kết quả", async () => {
    api.fetchFlightSearch.mockResolvedValue({ outboundFlights: [1, 2, 3, 4].map((id) => flight(id)) });
    const result = await search(ready);

    expect(api.fetchFlightSearch).toHaveBeenCalledWith({
      from: "SGN",
      to: "HAN",
      departureDate: "2027-01-05",
      returnDate: null,
      tripType: "one_way",
      adultCount: 1,
      childCount: 0,
      infantCount: 0
    });
    expect(result.reply).toBe(
      "Có 4 chuyến từ Thành phố Hồ Chí Minh đến Hà Nội ngày 05/01/2027. Dưới đây là 3 chuyến đầu:"
    );
    expect(result.flights).toHaveLength(3);
    expect(result.flights?.[0]).toMatchObject({ price: 5000, seatsLeft: 156 });
    expect(result.flights?.[0].href).toMatch(/^\/booking/);
    expect(hrefs(result.actions)).toContain(searchPath);
    expect(result.actions).toContainEqual({ label: "Gặp nhân viên", openStaff: true });
    expect(result.isPrivate).toBe(false);
  });

  it("lấy giá của hạng còn ghế và bỏ nút chọn khi hết chỗ", async () => {
    api.fetchFlightSearch.mockResolvedValue({
      outboundFlights: [
        flight(1, [fare(5000, 0), fare(10000, 3)]),
        flight(2, [fare(5000, 0), fare(10000, 0)])
      ]
    });
    const { flights, reply } = await search(ready);

    expect(reply).toBe("Có 2 chuyến từ Thành phố Hồ Chí Minh đến Hà Nội ngày 05/01/2027:");
    expect(flights?.[0]).toMatchObject({ price: 10000, seatsLeft: 3 });
    expect(flights?.[1]).toMatchObject({ price: 4000, seatsLeft: 0, href: null });
  });

  it("nói rõ khi không có chuyến mở bán", async () => {
    api.fetchFlightSearch.mockResolvedValue({ outboundFlights: [] });
    const result = await search(ready);
    expect(result.reply).toContain("chưa có chuyến đang mở bán");
    expect(result.flights).toBeUndefined();
  });

  it.each([
    [{ ...ready, from: null, awaiting: "from" }, null, "Bạn muốn bay từ đâu?"],
    [{ ...ready, to: null, awaiting: "to" }, null, "Bạn muốn bay đến đâu?"],
    [{ ...ready, date: null, awaiting: "date" }, null, "Bạn muốn bay ngày nào? Ví dụ: 5/1 hoặc ngày mai."],
    [{ ...ready, date: null, awaiting: "date" }, "invalid-date", "Ngày này không có trong lịch"],
    [{ ...ready, date: null, awaiting: "date" }, "past-date", "Ngày này đã qua"],
    [{ ...ready, to: null, awaiting: "to" }, "same-place", "Điểm đi và điểm đến đang trùng nhau"]
  ] as const)("hỏi lại mà không gọi API %#", async (slots, problem, text) => {
    const result = await search(slots, problem);
    expect(result.reply).toContain(text);
    expect(result.slots).toEqual(slots);
    expect(api.fetchFlightSearch).not.toHaveBeenCalled();
  });

  it("không bịa dữ liệu khi API tìm chuyến lỗi", async () => {
    api.fetchFlightSearch.mockRejectedValue(new ApiClientError("lỗi", 0));
    const result = await search(ready);
    expect(result.reply).toContain("chưa lấy được danh sách chuyến");
    expect(result.reply).not.toMatch(/\d{2}:\d{2}|₫/);
    expect(result.flights).toBeUndefined();
    expect(hrefs(result.actions)).toContain(searchPath);
  });

  it("không chờ quá 10 giây", async () => {
    vi.useFakeTimers();
    api.fetchFlightSearch.mockReturnValue(new Promise(() => undefined));
    const pending = search(ready);
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await pending).reply).toContain("chưa lấy được danh sách chuyến");
  });

  it("trả tình trạng chuyến theo API", async () => {
    api.fetchFlightStatus.mockResolvedValue({
      flights: [{ ...flight(2), code: "AT02270103", statusLabel: "Đúng giờ", gate: "G2", note: "" }]
    });
    const result = await status();
    for (const text of ["AT02270103", SGN.name, HAN.name, "05:45", "07:55", "05/01/2027", "G2", "Đúng giờ"]) {
      expect(result.reply).toContain(text);
    }
    expect(hrefs(result.actions)).toContain("/flight-status?code=AT02270103");
  });

  it("phân biệt không có chuyến, không còn hiển thị và lỗi API", async () => {
    api.fetchFlightStatus.mockRejectedValueOnce(new ApiClientError("không có", 404));
    expect((await status()).reply).toContain("Mình không tìm thấy chuyến AT02270103.");

    api.fetchFlightStatus.mockResolvedValueOnce({ flights: [] });
    expect((await status()).reply).toContain("không còn hiển thị trên trang tra cứu");

    api.fetchFlightStatus.mockRejectedValueOnce(new ApiClientError("lỗi", 500));
    expect((await status()).reply).toContain("chưa lấy được tình trạng chuyến AT02270103");
  });

  it.each([
    ["chưa đăng nhập", null],
    ["tài khoản nhân viên", session(["backoffice.support"])]
  ])("đặt chỗ, %s: dẫn sang trang xác minh OTP", async (_name, currentSession) => {
    const result = await lookUp(currentSession);
    expect(api.fetchManageBooking).not.toHaveBeenCalled();
    expect(hrefs(result.actions)).toContain("/manage-booking?bookingCode=MRV5JD");
    expect(result.reply).toContain("OTP");
    expect(result.isPrivate).toBe(true);
  });

  it("hiện đặt chỗ của khách mà không lộ thông tin cá nhân", async () => {
    api.fetchManageBooking.mockResolvedValue(booking);
    const result = await lookUp(session());

    expect(api.fetchManageBooking).toHaveBeenCalledWith("MRV5JD", "token-thu", undefined, {
      showErrorToast: false
    });
    expect(result.booking).toMatchObject({
      code: "MRV5JD",
      statusLabel: "Đã xuất vé",
      totalAmount: 1490000,
      segments: [{ code: "AT01270105", route: "Thành phố Hồ Chí Minh → Hà Nội" }]
    });
    expect(result.booking?.segments[0].departureLabel).toContain("05/01/2027");
    expect(JSON.stringify(result)).not.toMatch(/Trần Quốc Bảo|lienhe@example\.com|0900000000/);
    expect(result.isPrivate).toBe(true);
  });

  it("phân biệt không thuộc tài khoản, hết phiên và lỗi API", async () => {
    api.fetchManageBooking.mockRejectedValueOnce(new ApiClientError("không có", 404));
    const missing = await lookUp(session());
    expect(missing.reply).toContain("không thấy đặt chỗ này trong tài khoản của bạn");
    expect(hrefs(missing.actions)).toContain("/manage-booking?bookingCode=MRV5JD");

    api.fetchManageBooking.mockRejectedValueOnce(new ApiClientError("hết phiên", 401));
    expect(hrefs((await lookUp(session())).actions)).toContain("/login");

    api.fetchManageBooking.mockRejectedValueOnce(new ApiClientError("lỗi", 500));
    const failed = await lookUp(session());
    expect(failed.reply).toContain("chưa lấy được thông tin đặt chỗ");
    expect(failed.isPrivate).toBe(true);
  });

  it("xin mã khi khách chưa cho mã đặt chỗ", async () => {
    const guest = await lookUp(null, null);
    expect(guest.reply).toContain("mã đặt chỗ 6 ký tự");
    expect(guest.reply).toMatch(/email.*OTP/);
    expect(guest.isPrivate).toBe(true);
    expect((await lookUp(session(), null)).reply).not.toContain("OTP");
  });

  it("mở chat nhân viên, kèm tổng đài và email khi khách muốn gặp nhân viên", async () => {
    const result = await buildAssistantReply({ kind: "staff" }, { slots: ready, session: null });
    expect(result.actions?.[0]).toEqual({ label: "Chat với nhân viên", openStaff: true });
    expect(hrefs(result.actions?.slice(1))).toEqual([
      "tel:19006868",
      "mailto:support@vietnam-airlines.vn"
    ]);
    expect(result.slots).toEqual(ready);
  });

  it("nhớ là đang chờ mã đặt chỗ", async () => {
    expect((await lookUp(null, null)).slots.awaiting).toBe("booking");
    const waiting: FlightSlots = { ...ready, awaiting: "booking" };
    const result = await buildAssistantReply(
      { kind: "booking", code: "MRV5JD" },
      { slots: waiting, session: null }
    );
    expect(result.slots).toEqual(ready);
  });

  it("nói rõ chỉ xem được chiều đi và hỏi lại ngày chưa rõ", async () => {
    api.fetchFlightSearch.mockResolvedValue({ outboundFlights: [flight(1)] });
    const result = await buildAssistantReply(
      { kind: "flight-search", slots: ready, problem: null, hasReturn: true },
      { slots: EMPTY_FLIGHT_SLOTS, session: null }
    );
    expect(result.reply).toContain("mới xem chiều đi");

    const unclear = await buildAssistantReply(
      {
        kind: "flight-search",
        slots: { ...ready, date: null, awaiting: "date" },
        problem: "unclear-date"
      },
      { slots: EMPTY_FLIGHT_SLOTS, session: null }
    );
    expect(unclear.reply).toContain("chưa rõ ngày");
  });
});
