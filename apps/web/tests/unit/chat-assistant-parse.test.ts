import { describe, expect, it } from "vitest";

import {
  findBookingCode,
  findFlightCode,
  findLocations,
  parseTravelDate
} from "@/lib/chat-assistant-parse";

const TODAY = "2027-01-02";
const codes = (text: string) => findLocations(text).map((item) => item.code);

describe("chat-assistant-parse", () => {
  it.each([
    ["Sài Gòn đi Hà Nội", ["SGN", "HAN"]],
    ["tp.hcm ra ha noi", ["SGN", "HAN"]],
    ["TP HCM - Huế", ["SGN", "HUI"]],
    ["Thành phố Hồ Chí Minh", ["SGN"]],
    ["SGN HAN", ["SGN", "HAN"]],
    ["SGN-HAN", ["SGN", "HAN"]],
    ["chuyen sgn han", ["SGN", "HAN"]],
    ["sgn đi han", ["SGN", "HAN"]],
    ["Thanh Hoá đi Tuy Hòa", ["THD", "TBB"]],
    ["Đà Nẵng".normalize("NFD"), ["DAD"]],
    ["đi vịnh Hạ Long", []],
    ["hết hạn thanh toán", []],
    ["het han thanh toan", []],
    ["thuê xe", []]
  ])("nhận địa điểm trong %s", (text, expected) => {
    expect(codes(text)).toEqual(expected);
  });

  it.each([
    ["hôm nay", "2027-01-02"],
    ["tối nay", "2027-01-02"],
    ["ngày mai", "2027-01-03"],
    ["mai", "2027-01-03"],
    ["ngày kia", "2027-01-04"],
    ["ngay mot", "2027-01-04"],
    ["5/1", "2027-01-05"],
    ["5-1", "2027-01-05"],
    ["2/1", "2027-01-02"],
    ["1/1", "2028-01-01"],
    ["05/01/2027", "2027-01-05"],
    ["ngày 5 tháng 1", "2027-01-05"],
    ["ngay 5 thang 1 nam 2027", "2027-01-05"]
  ])("đọc ngày %s", (text, isoDate) => {
    expect(parseTravelDate(text, TODAY)).toEqual({ status: "valid", isoDate });
  });

  it("phân biệt ngày sai, ngày đã qua và không có ngày", () => {
    expect(parseTravelDate("31/2", TODAY)).toEqual({ status: "invalid" });
    expect(parseTravelDate("01/01/2026", TODAY)).toEqual({ status: "past", isoDate: "2026-01-01" });
    expect(parseTravelDate("3 ngày 2 đêm", TODAY)).toEqual({ status: "none" });
    expect(parseTravelDate("mot chuyen di Ha Noi", TODAY)).toEqual({ status: "none" });
  });

  it("nhận mã chuyến", () => {
    expect(findFlightCode("Chuyến at02270103 có trễ không?")).toBe("AT02270103");
    expect(findFlightCode("VN 5201")).toBe("VN5201");
    expect(findFlightCode("MRV5JD")).toBeNull();
  });

  it.each([
    ["Kiểm tra mã đặt chỗ MRV5JD", true, "MRV5JD"],
    ["mã đặt chỗ abcdef", true, "ABCDEF"],
    ["mã đặt chỗ VN5201", true, "VN5201"],
    ["booking của tôi bay VN5201", true, null],
    ["ma dat cho chuyen bay", true, null],
    ["mrv5jd", false, "MRV5JD"],
    ["ABCDEF", false, "ABCDEF"],
    ["abcdef", false, null],
    ["234567", false, null],
    ["234567", true, null],
    ["0912345678", true, null],
    ["VN5201", false, null],
    ["PLEIKU", false, null],
    ["Tôi muốn tra cứu mã đặt chỗ", true, null]
  ])("nhận mã đặt chỗ trong %s", (text, hasPhrase, expected) => {
    expect(findBookingCode(text, hasPhrase)).toBe(expected);
  });

  // 02/01/2027 là thứ Bảy.
  it.each([
    ["10 tháng 1", "2027-01-10"],
    ["ngày 10", "2027-01-10"],
    ["ngày 1", "2027-02-01"],
    ["mùng 5", "2027-01-05"],
    ["10/1/27", "2027-01-10"],
    ["10.1", "2027-01-10"],
    ["thứ 6", "2027-01-08"],
    ["thu sau", "2027-01-08"],
    ["thứ bảy", "2027-01-02"],
    ["chủ nhật", "2027-01-03"],
    ["thứ 6 tuần sau", "2027-01-08"],
    ["chủ nhật tuần sau", "2027-01-10"]
  ])("đọc cách nói ngày thường gặp: %s", (text, isoDate) => {
    expect(parseTravelDate(text, TODAY)).toEqual({ status: "valid", isoDate });
  });

  it.each([
    "SGN HAN 3-4 người",
    "đi 2-3 ngày",
    "khoảng 1-2 triệu",
    "có hỗ trợ 24/7 không",
    "1.5 triệu",
    "lần thứ 2",
    "mùng 5 Tết",
    "cuối tuần"
  ])("không coi là ngày: %s", (text) => {
    expect(parseTravelDate(text, TODAY)).toEqual({ status: "none" });
  });

  it.each([
    ["vé cho chị Mai đi Hà Nội", null],
    ["ve cho chi mai di Ha Noi", null],
    ["cảm ơn chị Mai", null],
    ["khách Nguyễn Thị Mai", null],
    ["vé cho chị Mai ngày mai", "2027-01-03"],
    ["em mai bay", "2027-01-03"],
    ["Mai đi Hà Nội", "2027-01-03"]
  ])("phân biệt tên Mai với ngày mai: %s", (text, isoDate) => {
    expect(parseTravelDate(text, TODAY)).toEqual(
      isoDate ? { status: "valid", isoDate } : { status: "none" }
    );
  });

  it.each(["THANKS", "PLEASE", "CANCEL"])("không coi từ thông dụng là mã: %s", (text) => {
    expect(findBookingCode(text, false)).toBeNull();
    expect(findBookingCode(`${text} đơn của tôi`, true)).toBeNull();
  });
});
