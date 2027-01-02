import { expect, test, type Page } from "@playwright/test";

import { jsonResponse, seedAuthSession, taoThoiDiemTuongLai } from "./e2e-helpers";
import { seatMapFixture } from "./seat-map-fixtures";

const NOI_DUNG_CONG_KHAI = {
  banners: [
    { title: "Mở bán vé Tết", subtitle: "Bay sớm giá tốt", cta: "Đặt vé ngay", locale: "vi" },
    { title: "Tet tickets", subtitle: null, cta: null, locale: "en" }
  ],
  articles: [{ title: "Chuẩn bị hành lý ngày Tết", category: "Cẩm nang", summary: "Cân hành lý trước khi ra sân bay.", locale: "vi" }],
  faqCards: [{ title: "Trẻ em cần giấy tờ gì?", category: "Giấy tờ", summary: "Mang theo giấy khai sinh.", locale: "vi" }]
};

async function giaLapNoiDung(page: Page, payload: unknown, status = 200) {
  await page.route("**/api/cms/homepage", (route) => route.fulfill(jsonResponse(payload, status)));
}

test("trang chủ hiển thị nội dung tiếng Việt đã phát hành", async ({ page }) => {
  await giaLapNoiDung(page, NOI_DUNG_CONG_KHAI);
  await page.goto("/");
  const khoi = page.getByRole("region", { name: "Tin từ Vietnam Airlines" });
  await expect(khoi.getByRole("heading", { name: "Mở bán vé Tết" })).toBeVisible();
  await expect(khoi.getByText("Bay sớm giá tốt")).toBeVisible();
  await expect(khoi.getByRole("heading", { name: "Chuẩn bị hành lý ngày Tết" })).toBeVisible();
  await expect(khoi.getByText("Tet tickets")).toHaveCount(0);
});

test("trang chủ ẩn khối nội dung khi API lỗi", async ({ page }) => {
  await giaLapNoiDung(page, { message: "Máy chủ đang bận." }, 500);
  const phanHoi = page.waitForResponse("**/api/cms/homepage");
  await page.goto("/");
  await phanHoi;
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Tin từ Vietnam Airlines" })).toHaveCount(0);
});

test("trang hỗ trợ có thêm câu hỏi đã phát hành", async ({ page }) => {
  await giaLapNoiDung(page, NOI_DUNG_CONG_KHAI);
  await page.goto("/support");
  await page.getByLabel("Tìm câu hỏi").fill("Trẻ em cần giấy tờ gì");
  await expect(page.getByText("Trẻ em cần giấy tờ gì?")).toBeVisible();
  await expect(page.getByText("Mang theo giấy khai sinh.")).toBeVisible();
});

test("trang thanh toán hiển thị trạng thái bằng tiếng Việt", async ({ page }) => {
  await page.route("**/api/bookings/B7D4Q2/payments/session", (route) => route.fulfill(jsonResponse({
    bookingCode: "B7D4Q2", provider: "sepay", sessionMode: "local", paymentUrl: null, paymentStatus: "pending",
    expiresAt: taoThoiDiemTuongLai(15), referenceCode: "SEPAY-000000000001", amount: 990000, bankName: "BIDV",
    accountNumber: null, accountHolderName: null, qrCodeUrl: null, qrCodeDataUrl: null, discountAmount: 0, appliedVoucherCode: null
  })));
  await page.goto("/booking/B7D4Q2/checkout");
  const chiTiet = page.locator(".booking-payment-detail-list");
  await expect(chiTiet.getByText("Chờ thanh toán", { exact: true })).toBeVisible();
  await expect(chiTiet.getByText("pending", { exact: true })).toHaveCount(0);
});

test("quản lý đặt chỗ hiển thị loại hành khách bằng tiếng Việt", async ({ page }) => {
  await seedAuthSession(page, { roles: ["customer"], permissions: ["customer.self_service"], mockMyNotifications: true });
  await page.route("**/api/bookings/manage/B7D4Q2", (route) => route.fulfill(jsonResponse({
    bookingCode: "B7D4Q2", status: "ticketed", paymentStatus: "paid", holdExpiresAt: taoThoiDiemTuongLai(15),
    ticketedAt: taoThoiDiemTuongLai(-1), tripType: "one_way",
    contact: { fullName: "Nguyễn Minh Anh", email: "a@example.com", phone: "0912345678" },
    passengers: [{ id: 1, fullName: "Nguyễn Minh Anh", passengerType: "adult", dateOfBirth: "1995-05-12", documentType: "CCCD", documentNumber: "079195001234" }],
    steps: [], seatSelections: [], paymentMethods: [], segments: [], ancillaries: [], tickets: [], boardingPasses: [], refundRequest: null,
    priceSummary: { baseAmount: 990000, ancillaryAmount: 0, discountAmount: 0, totalAmount: 990000, currency: "VND", appliedVoucherCode: null }
  })));
  await page.goto("/manage-booking?bookingCode=B7D4Q2");
  await expect(page.getByText("Người lớn", { exact: true })).toBeVisible();
  await expect(page.getByText("adult", { exact: true })).toHaveCount(0);
});

test("trạng thái chuyến bay có màu nền riêng", async ({ page }) => {
  // Trang tình trạng chuyến lấy dữ liệu ở máy chủ nên kiểm tra CSS trên thẻ dựng sẵn.
  await page.goto("/flight-status");
  const mau = await page.evaluate(() => ["success", "warning", "danger", "info", "neutral"].map((tone) => {
    const the = document.createElement("span");
    the.className = `status-chip status-chip-${tone}`;
    document.body.append(the);
    const nen = getComputedStyle(the).backgroundColor;
    the.remove();
    return nen;
  }));
  expect(new Set(mau).size).toBe(5);
  expect(mau).not.toContain("rgba(0, 0, 0, 0)");
});

test("giữ chỗ thiếu ghế trên điện thoại thì đưa lỗi vào tầm nhìn", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/flights/18/seat-map", (route) => route.fulfill(jsonResponse(seatMapFixture())));
  await page.route("**/api/flights/18/booking-options", (route) => route.fulfill(jsonResponse({
    flightId: 18, code: "VN5201", originCode: "SGN", destinationCode: "HAN", from: "Hồ Chí Minh", to: "Hà Nội",
    departureAt: taoThoiDiemTuongLai(1440), arrivalAt: taoThoiDiemTuongLai(1570), baseFare: 1490000, seats: [],
    fareOptions: [{ inventoryId: 1801, fareFamily: "pho_thong_tiet_kiem", title: "Phổ thông tiết kiệm", price: 1490000, seatsLeft: 120, totalSeats: 120, rowStart: 9, rowEnd: 28 }]
  })));
  const query = new URLSearchParams({
    adultCount: "1", childCount: "0", infantCount: "0", tripType: "one_way", segment1FlightId: "18", segment1Code: "VN5201",
    segment1From: "Hồ Chí Minh", segment1To: "Hà Nội", segment1OriginCode: "SGN", segment1DestinationCode: "HAN",
    segment1DepartureAt: taoThoiDiemTuongLai(1440), segment1ArrivalAt: taoThoiDiemTuongLai(1570),
    segment1DepartureTime: "08:00", segment1ArrivalTime: "10:10", segment1BaseFare: "1490000"
  });
  await page.goto(`/booking?${query}`);
  await expect(page.locator(".seat-map-cabin")).toBeVisible();
  await page.getByLabel("Họ và tên").first().fill("Khách thử");
  await page.getByLabel("Email", { exact: true }).fill("guest@example.com");
  await page.getByLabel("Số điện thoại").fill("0900000000");
  await page.getByLabel("Họ và tên").nth(1).fill("Khách thử");
  await page.getByLabel("Ngày sinh").fill("12/05/1995");
  await page.getByLabel("Số giấy tờ").fill("123456789000");
  await page.getByRole("button", { name: "Tiếp tục / Giữ chỗ" }).click();
  const loi = page.getByRole("alert").filter({ hasText: "Không thể giữ chỗ" });
  await expect(loi).toBeInViewport({ ratio: 1 });
  // Thanh hành động cố định không được che thông báo.
  await expect.poll(() => page.evaluate(() => {
    const the = document.querySelector(".booking-inline-error")!.getBoundingClientRect();
    const thanh = document.querySelector(".booking-submit-row")!.getBoundingClientRect();
    return the.bottom <= thanh.top || the.top >= thanh.bottom;
  })).toBe(true);
});
