import { expect, test, type Page } from "@playwright/test";

import { jsonResponse } from "./e2e-helpers";

const danhSachSanBay = [
  { code: "HAN", cityName: "Hà Nội", airportName: "Nội Bài", terminalLabel: "Nhà ga nội địa" },
  { code: "DAD", cityName: "Đà Nẵng", airportName: "Đà Nẵng", terminalLabel: "Nhà ga nội địa" }
];

async function giaLapSanBay(page: Page) {
  await page.route("**/api/airports**", async (route) => {
    const tuKhoa = (new URL(route.request().url()).searchParams.get("query") ?? "").toLowerCase();
    await route.fulfill(jsonResponse(
      danhSachSanBay.filter((sanBay) => sanBay.cityName.toLowerCase().includes(tuKhoa))
    ));
  });
}

for (const { ten, duongDan, form } of [
  { ten: "trang chủ", duongDan: "/", form: ".search-panel" },
  { ten: "trang kết quả", duongDan: "/search", form: ".search-toolbar-card" }
]) {
  test(`${ten} tìm được chuyến khi nhập tên thành phố`, async ({ page }) => {
    await giaLapSanBay(page);
    await page.goto(duongDan);
    const bieuMau = page.locator(form);
    const sanBay = bieuMau.locator(".route-field input");
    // Chờ React gắn xong sự kiện, nếu không nội dung vừa nhập có thể bị trả về mặc định.
    const khuHoi = bieuMau.getByRole("button", { name: "Khứ hồi", exact: true });
    await expect(async () => {
      await khuHoi.click();
      await expect(khuHoi).toHaveClass(/active/, { timeout: 500 });
    }).toPass();
    await sanBay.first().fill("Đà Nẵng");
    await sanBay.last().fill("Hà Nội");
    await bieuMau.locator("button[type=submit]").click();

    await page.waitForURL(/\/search\?/);
    const thamSo = new URL(page.url()).searchParams;
    expect(thamSo.get("from")).toBe("DAD");
    expect(thamSo.get("to")).toBe("HAN");
    await expect(page.locator(".search-toolbar-card .route-field input").last()).toHaveValue("HAN");
  });
}

test("Tra cứu nhanh đồng bộ lại mã chuyến và ngày trong form", async ({ page }) => {
  await page.goto("/flight-status?code=VN5201&date=2099-12-28");
  const oNhap = page.locator(".lookup-card input:not(.date-input-native-proxy)");
  await expect(oNhap.first()).toHaveValue("VN5201");
  await expect(oNhap.last()).toHaveValue("28/12/2099");

  await page.getByRole("link", { name: "Tra cứu nhanh" }).click();
  await page.waitForURL((url) => !url.searchParams.has("code"));

  const [nam, thang, ngay] = (new URL(page.url()).searchParams.get("date") ?? "").split("-");
  await expect(oNhap.first()).toHaveValue("");
  await expect(oNhap.last()).toHaveValue(`${ngay}/${thang}/${nam}`);
});

test("nút Tra cứu nhanh vẫn có nền sáng khi rê chuột", async ({ page }) => {
  await page.goto("/flight-status");
  const nut = page.getByRole("link", { name: "Tra cứu nhanh" });
  await nut.hover();

  // Nền trong suốt sẽ để lộ thẻ xanh đậm phía sau, làm chữ xanh đậm không đọc được.
  await expect(nut).toHaveCSS("background-color", "rgb(255, 255, 255)");
});
