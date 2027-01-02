import { expect, test, type Page } from "@playwright/test";

import { jsonResponse, seedAuthSession } from "./e2e-helpers";

const STORAGE_KEY = "qlvmb.chat.assistant.v1";

function ngayMaiVietNam() {
  const ngay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
    new Date(Date.now() + 24 * 60 * 60 * 1000)
  );
  const [nam, thang, so] = ngay.split("-");
  return { iso: ngay, ngan: `${Number(so)}/${Number(thang)}`, day: `${so}/${thang}/${nam}` };
}

function taoChuyen(flightId: number) {
  const { iso } = ngayMaiVietNam();
  return {
    flightId,
    code: `VN520${flightId}`,
    from: "Thành phố Hồ Chí Minh",
    to: "Hà Nội",
    originCode: "SGN",
    destinationCode: "HAN",
    departureAt: `${iso}T05:45:00+07:00`,
    arrivalAt: `${iso}T07:55:00+07:00`,
    departureTime: "05:45",
    arrivalTime: "07:55",
    duration: "2g 10p",
    status: "scheduled",
    baseFare: 5000,
    fares: [
      { inventoryId: flightId, fareFamily: "pho_thong_tiet_kiem", title: "Tiết kiệm", price: 5000, seatsLeft: 168, totalSeats: 168 }
    ]
  };
}

async function giaLapTimChuyen(page: Page) {
  const yeuCau: URL[] = [];
  await page.route("**/api/flights/search**", async (route) => {
    const url = new URL(route.request().url());
    yeuCau.push(url);
    const flights = [1, 2].map(taoChuyen);
    await route.fulfill(
      jsonResponse({
        tripType: "one_way",
        from: "",
        to: "",
        filters: [],
        flights,
        fares: [],
        criteria: Object.fromEntries(url.searchParams),
        outboundFlights: flights,
        returnFlights: []
      })
    );
  });
  return yeuCau;
}

const datCho = {
  bookingCode: "MRV5JD",
  status: "ticketed",
  paymentStatus: "paid",
  holdExpiresAt: null,
  ticketedAt: null,
  tripType: "one_way",
  steps: [],
  segments: [
    { inventoryId: 1, code: "VN5201", from: "Thành phố Hồ Chí Minh", to: "Hà Nội", originCode: "SGN", destinationCode: "HAN", departureAt: "2099-01-05T05:45:00+07:00", arrivalAt: "2099-01-05T07:55:00+07:00" }
  ],
  contact: null,
  passengers: [],
  ancillaries: [],
  seatSelections: [],
  tickets: [],
  boardingPasses: [],
  refundRequest: null,
  paymentMethods: [],
  priceSummary: { baseAmount: 1490000, ancillaryAmount: 0, discountAmount: 0, totalAmount: 1490000, currency: "VND", appliedVoucherCode: null }
};

async function dangNhapKhach(page: Page) {
  return seedAuthSession(page, {
    roles: ["customer"],
    permissions: ["customer.self_service"],
    userId: 7,
    email: "khach@example.com",
    displayName: "Khách thử",
    mockMyNotifications: true
  });
}

async function moChat(page: Page, duongDan = "/support") {
  await page.goto(duongDan);
  const nut = page.locator(".chatbot-button");
  await expect(async () => {
    if (await nut.isVisible()) {
      await nut.click({ timeout: 2000 });
    }
    await expect(page.locator("#chatbot-panel")).toBeVisible({ timeout: 500 });
  }).toPass();
}

async function hoi(page: Page, cauHoi: string) {
  await page.locator(".chatbot-input").fill(cauHoi);
  await page.locator(".chatbot-input").press("Enter");
  await expect(page.locator(".chat-message-pending")).toHaveCount(0);
}

test("hiện chuyến bay thật và không gọi máy chủ chat", async ({ page }) => {
  const yeuCau = await giaLapTimChuyen(page);
  let soLanGoiChat = 0;
  await page.route("**/api/chatbot", async (route) => {
    soLanGoiChat += 1;
    await route.fulfill(jsonResponse({ reply: "máy chủ chat" }));
  });
  const ngay = ngayMaiVietNam();

  await moChat(page);
  await hoi(page, `Ngày ${ngay.ngan} có chuyến nào từ Sài Gòn đi Hà Nội, giá bao nhiêu?`);

  const the = page.locator(".chat-flight-card");
  await expect(the).toHaveCount(2);
  await expect(the.first()).toContainText("05:45");
  await expect(the.first()).toContainText("07:55");
  await expect(the.first()).toContainText("5.000");
  await expect(the.first()).toContainText("168 ghế");
  await expect(page.locator(".chatbot-conversation")).toContainText(ngay.day);
  expect(yeuCau[0].searchParams.get("departureDate")).toBe(ngay.iso);
  expect(soLanGoiChat).toBe(0);
});

test("giữ cuộc trò chuyện khi chọn chuyến và khi tải lại trang", async ({ page }) => {
  await giaLapTimChuyen(page);
  await moChat(page);
  await hoi(page, "SGN đi HAN ngày mai");
  await page.evaluate(() => Object.assign(window, { __chatMarker: 1 }));
  await page.getByRole("link", { name: /Chọn chuyến này/ }).first().click();
  await page.waitForURL(/\/booking/);
  expect(await page.evaluate(() => (window as unknown as { __chatMarker?: number }).__chatMarker)).toBe(1);
  await expect(page.locator(".chat-message-user")).toContainText("SGN đi HAN ngày mai");

  await moChat(page, page.url());
  await expect(page.locator(".chat-message-user")).toContainText("SGN đi HAN ngày mai");
  await expect(page.locator(".chat-flight-card")).toHaveCount(2);
});

test("hỏi lại từng phần còn thiếu", async ({ page }) => {
  const yeuCau = await giaLapTimChuyen(page);
  await moChat(page);
  await hoi(page, "Tôi muốn mua vé đi Hà Nội");
  await expect(page.locator(".chat-message-bot").last()).toContainText("Bạn muốn bay từ đâu?");
  await hoi(page, "Huế");
  await expect(page.locator(".chat-message-bot").last()).toContainText("Bạn muốn bay ngày nào?");
  await hoi(page, "ngày mai");
  await expect(page.locator(".chat-flight-card")).toHaveCount(2);
  expect(yeuCau[0].searchParams.get("from")).toBe("HUI");
});

test("không gửi mã đặt chỗ tới máy chủ chat", async ({ page }) => {
  await dangNhapKhach(page);
  await page.route("**/api/bookings/manage/MRV5JD", (route) => route.fulfill(jsonResponse(datCho)));
  const noiDung: string[] = [];
  await page.route("**/api/chatbot", async (route) => {
    noiDung.push(route.request().postData() ?? "");
    await route.fulfill(jsonResponse({ reply: "Trả lời thử" }));
  });

  await moChat(page);
  await hoi(page, "Kiểm tra mã đặt chỗ MRV5JD");
  const the = page.locator(".chat-booking-card");
  await expect(the).toContainText("Đã xuất vé");
  await expect(the).toContainText("1.490.000");
  await hoi(page, "Trẻ em có cần giấy tờ không?");
  await page.getByRole("button", { name: "Du lịch", exact: true }).click();
  await hoi(page, "gợi ý đi biển");

  expect(noiDung).toHaveLength(2);
  expect(noiDung.join()).not.toContain("MRV5JD");
  expect(noiDung[0]).toContain("giấy tờ");
});

async function dangXuat(page: Page) {
  await page.evaluate(() => {
    window.localStorage.removeItem("qlvmb.auth.session");
    window.dispatchEvent(new Event("qlvmb:auth-session-updated"));
  });
}

test("đăng xuất thì xóa cuộc trò chuyện, làm mới phiên thì giữ", async ({ page }) => {
  await dangNhapKhach(page);
  await page.route("**/api/bookings/manage/MRV5JD", (route) => route.fulfill(jsonResponse(datCho)));
  await moChat(page);
  await hoi(page, "Kiểm tra mã đặt chỗ MRV5JD");
  const the = page.locator(".chat-booking-card");
  await expect(the).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event("qlvmb:auth-session-updated")));
  await expect(the).toBeVisible();

  await dangXuat(page);
  await expect(the).toHaveCount(0);
  await expect(page.locator(".chat-message-user")).toHaveCount(0);
  await expect(page.locator("#chatbot-panel")).toContainText("Phiên đăng nhập đã kết thúc");
  await expect(page.locator('#chatbot-panel a[href="/login"]')).toBeVisible();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).not.toContain("MRV5JD");
});

test("không hiện đặt chỗ trả về sau khi đã đăng xuất", async ({ page }) => {
  await dangNhapKhach(page);
  let tra: () => void = () => undefined;
  const cho = new Promise<void>((resolve) => {
    tra = resolve;
  });
  await page.route("**/api/bookings/manage/MRV5JD", async (route) => {
    await cho;
    await route.fulfill(jsonResponse(datCho));
  });
  await moChat(page);
  await page.locator(".chatbot-input").fill("Kiểm tra mã đặt chỗ MRV5JD");
  await page.locator(".chatbot-input").press("Enter");
  await expect(page.locator(".chat-message-pending")).toBeVisible();

  await dangXuat(page);
  const daTra = page.waitForResponse("**/api/bookings/manage/MRV5JD");
  tra();
  await daTra;
  await page.waitForTimeout(300);

  await expect(page.locator("#chatbot-panel")).not.toContainText("MRV5JD");
  await expect(page.locator(".chatbot-input")).toBeEnabled();
  await hoi(page, "Gặp nhân viên");
  await expect(page.locator(".chat-message-bot").last()).toContainText("1900 6868");
});

test("dẫn khách tới tổng đài và email khi cần người thật", async ({ page }) => {
  await moChat(page);
  await hoi(page, "Cho tôi gặp nhân viên");
  await expect(page.locator('#chatbot-panel a[href="tel:19006868"]')).toBeVisible();
  await expect(page.locator('#chatbot-panel a[href="mailto:support@vietnam-airlines.vn"]')).toBeVisible();
});

test("nói rõ khi không lấy được danh sách chuyến", async ({ page }) => {
  await page.route("**/api/flights/search**", (route) => route.fulfill(jsonResponse({ message: "lỗi" }, 500)));
  await moChat(page);
  await hoi(page, "SGN đi HAN ngày mai");
  await expect(page.locator(".chat-message-bot").last()).toContainText("chưa lấy được danh sách chuyến");
  await expect(page.locator('#chatbot-panel a[href^="/search?"]')).toBeVisible();
  await expect(page.locator(".chat-flight-card")).toHaveCount(0);
  await expect(page.getByText("Hệ thống gặp sự cố")).toHaveCount(0);

  await page.getByRole("button", { name: "Gặp nhân viên", exact: true }).click();
  await expect(page.locator('#chatbot-panel a[href="tel:19006868"]')).toBeVisible();
});

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 700 }]) {
  test(`thẻ chuyến dùng được ở ${viewport.width}px và bằng bàn phím`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await giaLapTimChuyen(page);
    await moChat(page);
    await hoi(page, "SGN đi HAN ngày mai");
    await expect(page.locator(".chat-flight-card")).toHaveCount(2);

    const tran = await page.locator(".chatbot-conversation").evaluate(
      (phan) => phan.scrollWidth - phan.clientWidth
    );
    expect(tran).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    for (const nut of await page.locator(".chat-message-action").all()) {
      expect((await nut.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath(`chat-${viewport.width}.png`) });

    const chon = page.getByRole("link", { name: /Chọn chuyến này/ }).first();
    await page.locator(".chatbot-close-button").focus();
    await expect(async () => {
      await page.keyboard.press("Tab");
      await expect(chon).toBeFocused({ timeout: 50 });
    }).toPass();
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/booking/);
    await expect(page.locator("#chatbot-panel")).toHaveCount(0);
  });
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1920, height: 720 },
  { width: 1536, height: 864 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 820, height: 1180 },
  { width: 844, height: 390 },
  { width: 667, height: 375 },
  { width: 390, height: 844 },
  { width: 320, height: 640 }
]) {
  test(`khung chat nằm trọn trong màn hình ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await giaLapTimChuyen(page);
    await moChat(page);

    async function kiemTraKhung() {
      for (const phan of ["#chatbot-panel", ".chatbot-close-button", ".chatbot-input", ".chatbot-send-icon-button"]) {
        const khung = await page.locator(phan).boundingBox();
        expect(khung!.x, phan).toBeGreaterThanOrEqual(0);
        expect(khung!.y, phan).toBeGreaterThanOrEqual(0);
        expect(khung!.x + khung!.width, phan).toBeLessThanOrEqual(viewport.width);
        expect(khung!.y + khung!.height, phan).toBeLessThanOrEqual(viewport.height);
      }
    }

    await kiemTraKhung();
    // Chat đang mở thì nút ẩn đi và khung nằm sát góc dưới bên phải.
    await expect(page.locator(".chatbot-button")).toBeHidden();
    const goc = (await page.locator("#chatbot-panel").boundingBox())!;
    expect(viewport.width - goc.x - goc.width).toBeLessThanOrEqual(20);
    expect(viewport.height - goc.y - goc.height).toBeLessThanOrEqual(20);
    await hoi(page, "SGN đi HAN ngày mai");
    await expect(page.locator(".chat-flight-card")).toHaveCount(2);
    expect((await page.locator(".chatbot-conversation").boundingBox())!.height).toBeGreaterThanOrEqual(100);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await kiemTraKhung();
    await page.screenshot({ path: testInfo.outputPath("vi-tri.png") });

    // Đóng chat không được kéo khách xuống cuối trang, nơi đặt nút mở chat.
    await page.keyboard.press("Escape");
    await expect(page.locator("#chatbot-panel")).toHaveCount(0);
    await expect(page.locator(".chatbot-button")).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
}
