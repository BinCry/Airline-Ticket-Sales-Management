import { afterEach, describe, expect, it, vi } from "vitest";

import { chuyenThanhMaSanBay } from "@/lib/airport-api";

const haNoi = { code: "HAN", cityName: "Hà Nội", airportName: "Nội Bài", terminalLabel: "Nhà ga nội địa" };
const daNang = { code: "DAD", cityName: "Đà Nẵng", airportName: "Đà Nẵng", terminalLabel: "Nhà ga nội địa" };
const hoChiMinh = {
  code: "SGN",
  cityName: "Thành phố Hồ Chí Minh",
  airportName: "Tân Sơn Nhất",
  terminalLabel: "Nhà ga nội địa"
};

function giaLapSanBay(danhSach: unknown[], status = 200) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(danhSach), {
    status,
    headers: { "Content-Type": "application/json" }
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chuyenThanhMaSanBay", () => {
  it("giữ nguyên mã ba chữ cái và không gọi API", async () => {
    const fetchMock = giaLapSanBay([]);

    expect(await chuyenThanhMaSanBay(" han ")).toBe("HAN");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("đổi tên thành phố thành mã, không phân biệt hoa thường", async () => {
    giaLapSanBay([haNoi]);

    expect(await chuyenThanhMaSanBay("hà nội")).toBe("HAN");
  });

  it("nhận tên gõ bằng dấu tổ hợp", async () => {
    giaLapSanBay([daNang, haNoi]);

    expect(await chuyenThanhMaSanBay("Hà Nội".normalize("NFD"))).toBe("HAN");
  });

  it("ưu tiên tên khớp hoàn toàn khi có nhiều gợi ý", async () => {
    giaLapSanBay([{ ...daNang, code: "XXX", cityName: "Hà Nội Mới" }, haNoi]);

    expect(await chuyenThanhMaSanBay("Hà Nội")).toBe("HAN");
  });

  it("chấp nhận tên một phần khi chỉ có một gợi ý", async () => {
    giaLapSanBay([hoChiMinh]);

    expect(await chuyenThanhMaSanBay("Hồ Chí Minh")).toBe("SGN");
  });

  it("không tự đoán khi có nhiều gợi ý gần giống", async () => {
    giaLapSanBay([daNang, haNoi]);

    expect(await chuyenThanhMaSanBay("Đà N")).toBe("ĐÀ N");
  });

  it("giữ nội dung đã nhập khi không tải được gợi ý", async () => {
    giaLapSanBay([], 500);

    expect(await chuyenThanhMaSanBay("Hà Nội")).toBe("HÀ NỘI");
  });
});
