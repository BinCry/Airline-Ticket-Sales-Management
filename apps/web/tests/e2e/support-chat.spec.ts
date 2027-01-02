import { expect, test, type Page, type Route } from "@playwright/test";

import { jsonResponse, seedAuthSession } from "./e2e-helpers";

type Tin = { body: string; clientMessageId: string | null; createdAt: string; id: number; senderName: string; senderType: string };

const bayGio = () => new Date().toISOString();

function taoCuoc(extra: Record<string, unknown> = {}) {
  return {
    id: 5,
    status: "WAITING",
    staffName: null as string | null,
    bookingCode: null as string | null,
    createdAt: bayGio(),
    closedAt: null as string | null,
    closedBy: null as string | null,
    unreadCount: 0,
    ...extra
  };
}

function taoTin(id: number, senderType: string, body: string, clientMessageId: string | null = null): Tin {
  return { id, senderType, senderName: senderType === "STAFF" ? "Lan" : "Khách thử", body, clientMessageId, createdAt: bayGio() };
}

async function dangNhap(page: Page, permissions: string[], userId = 7) {
  await seedAuthSession(page, { roles: ["thu"], permissions, userId, displayName: "Khách thử", mockMyNotifications: true });
}

// Luồng thông báo giả: giữ kết nối mở và cho test tự đẩy sự kiện.
async function giaLapLuong(page: Page) {
  await page.addInitScript(() => {
    const fetchGoc = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith("/api/notifications/stream")) {
        return fetchGoc(input, init);
      }
      const stream = new ReadableStream({
        start(controller) {
          Object.assign(window, {
            __day: (text: string) => controller.enqueue(new TextEncoder().encode(text))
          });
        }
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    };
  });
  return (kind: string, conversationId = 5) =>
    page.evaluate(
      (text) => (window as unknown as { __day: (value: string) => void }).__day(text),
      `event:support-chat\ndata:{"conversationId":${conversationId},"kind":"${kind}"}\n\n`
    );
}

async function giaLapKhach(page: Page) {
  const may = {
    cuoc: null as ReturnType<typeof taoCuoc> | null,
    daGui: [] as string[],
    loiKhiGui: null as { status: number; message: string } | null,
    tin: [] as Tin[]
  };
  await page.route(/\/api\/me\/support-chat/, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const duoi = url.pathname.split("/support-chat")[1];
    const body = request.postDataJSON() as Record<string, string> | null;

    if (request.method() === "GET" && duoi === "") {
      return may.cuoc ? route.fulfill(jsonResponse(may.cuoc)) : route.fulfill({ status: 204 });
    }
    if (request.method() === "GET") {
      const afterId = Number(url.searchParams.get("afterId"));
      return route.fulfill(jsonResponse(may.tin.filter(({ id }) => id > afterId)));
    }
    if (duoi === "/read") {
      may.cuoc!.unreadCount = 0;
      return route.fulfill({ status: 204 });
    }
    if (duoi === "/close") {
      may.cuoc = { ...may.cuoc!, status: "CLOSED", closedBy: "CUSTOMER", closedAt: bayGio() };
      return route.fulfill(jsonResponse(may.cuoc));
    }

    may.daGui.push(body!.clientMessageId);
    if (may.loiKhiGui) {
      const { message, status } = may.loiKhiGui;
      return route.fulfill(jsonResponse({ message }, status));
    }
    const tin = taoTin(may.tin.length + 1, "CUSTOMER", body!.message ?? body!.body, body!.clientMessageId);
    may.tin.push(tin);
    if (duoi === "") {
      may.cuoc = taoCuoc({ id: (may.cuoc?.id ?? 4) + 1, bookingCode: body!.bookingCode });
      return route.fulfill(jsonResponse(may.cuoc, 201));
    }
    return route.fulfill(jsonResponse(tin));
  });
  return may;
}

async function moTabNhanVien(page: Page) {
  const nut = page.locator(".chatbot-button");
  await expect(async () => {
    if (await nut.isVisible()) {
      await nut.click({ timeout: 2000 });
    }
    await expect(page.locator("#chatbot-panel")).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.locator(".chatbot-mode-tab", { hasText: "Nhân viên" }).click();
}

const oNhap = (page: Page) => page.getByLabel("Tin nhắn gửi nhân viên");
const cacTin = (page: Page) => page.locator("#chatbot-panel .support-message");

test.describe("khách chat với nhân viên", () => {
  test("chưa đăng nhập thì được mời đăng nhập và vẫn có tổng đài", async ({ page }) => {
    await page.goto("/support");
    await moTabNhanVien(page);
    await expect(page.locator('#chatbot-panel a[href="/login"]')).toBeVisible();
    await expect(page.locator('#chatbot-panel a[href="tel:19006868"]')).toBeVisible();
    await expect(oNhap(page)).toHaveCount(0);
  });

  test("bắt đầu, chờ, nhận trả lời ngay rồi kết thúc", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    const day = await giaLapLuong(page);
    const may = await giaLapKhach(page);
    await page.goto("/support");
    await moTabNhanVien(page);

    await page.getByLabel("Mã đặt chỗ (không bắt buộc)").fill("df88wp");
    await oNhap(page).fill("Tôi muốn hoàn vé");
    await oNhap(page).press("Enter");
    await expect(page.locator("#chatbot-panel")).toContainText("Nhân viên sẽ trả lời tại đây");
    await expect(cacTin(page)).toHaveCount(1);
    await expect(oNhap(page)).toHaveValue("");
    expect(may.cuoc?.bookingCode).toBe("DF88WP");

    may.cuoc = { ...may.cuoc!, status: "ACTIVE", staffName: "Lan", unreadCount: 1 };
    may.tin.push(taoTin(2, "STAFF", "<b>Chào bạn</b>\nMình là Lan"));
    await day("MESSAGE");
    await expect(page.locator("#chatbot-panel")).toContainText("trò chuyện với Lan", { timeout: 2000 });
    // Nội dung luôn là văn bản thuần.
    await expect(cacTin(page).last()).toContainText("<b>Chào bạn</b>");
    await expect.poll(() => may.cuoc?.unreadCount).toBe(0);

    await page.getByRole("button", { name: "Kết thúc", exact: true }).click();
    await page.getByRole("group", { name: "Xác nhận kết thúc" }).getByRole("button", { name: "Kết thúc" }).click();
    await expect(page.locator("#chatbot-panel")).toContainText("Bạn đã kết thúc");
    await expect(cacTin(page)).toHaveCount(2);
    await page.getByRole("button", { name: "Bắt đầu cuộc mới" }).click();
    await expect(oNhap(page)).toBeVisible();
  });

  test("gửi lỗi thì giữ nội dung và gửi lại cùng mã", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    await giaLapLuong(page);
    const may = await giaLapKhach(page);
    may.cuoc = taoCuoc({ status: "ACTIVE", staffName: "Lan" });
    may.loiKhiGui = { status: 503, message: "Máy chủ đang bận." };
    await page.goto("/support");
    await moTabNhanVien(page);

    await oNhap(page).fill("Xin chào");
    await oNhap(page).press("Enter");
    await expect(page.locator("#chatbot-panel [role=alert]")).toContainText("Máy chủ đang bận");
    await expect(oNhap(page)).toHaveValue("Xin chào");

    may.loiKhiGui = null;
    await oNhap(page).press("Enter");
    await expect(cacTin(page)).toHaveCount(1);
    expect(may.daGui).toHaveLength(2);
    expect(may.daGui[0]).toBe(may.daGui[1]);
  });

  test("nhân viên kết thúc lúc khách đang gõ thì không mất nội dung", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    await giaLapLuong(page);
    const may = await giaLapKhach(page);
    may.cuoc = taoCuoc({ status: "ACTIVE", staffName: "Lan" });
    await page.goto("/support");
    await moTabNhanVien(page);
    await oNhap(page).fill("Còn một câu nữa");

    may.cuoc = { ...may.cuoc, status: "CLOSED", closedBy: "STAFF", closedAt: bayGio() };
    may.loiKhiGui = { status: 409, message: "Cuộc trò chuyện đã kết thúc." };
    await oNhap(page).press("Enter");
    await expect(page.locator("#chatbot-panel")).toContainText("Nhân viên đã kết thúc");
    await page.getByRole("button", { name: "Bắt đầu cuộc mới" }).click();
    await expect(oNhap(page)).toHaveValue("Còn một câu nữa");
  });

  test("API chưa có chat thì hiện tổng đài, không báo lỗi nổi", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    await page.route(/\/api\/me\/support-chat/, (route) => route.fulfill(jsonResponse({ message: "không có" }, 404)));
    await page.goto("/support");
    await moTabNhanVien(page);
    await expect(page.locator("#chatbot-panel")).toContainText("chưa mở được chat");
    await expect(page.locator('#chatbot-panel a[href="tel:19006868"]')).toBeVisible();
    await expect(page.getByText("Không thể xử lý yêu cầu")).toHaveCount(0);
  });

  test("hiện số tin chưa đọc khi khung đang đóng", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    const day = await giaLapLuong(page);
    const may = await giaLapKhach(page);
    may.cuoc = taoCuoc({ status: "ACTIVE", staffName: "Lan" });
    await page.goto("/support");
    await expect(page.locator(".chatbot-button")).toBeVisible();
    may.cuoc.unreadCount = 2;
    await day("MESSAGE");
    await expect(page.locator(".chatbot-button .support-unread")).toHaveText("2");
    await moTabNhanVien(page);
    await expect(page.locator(".support-unread")).toHaveCount(0);
  });

  test("điền sẵn câu hỏi gần nhất nhưng không tự gửi", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    await giaLapLuong(page);
    const may = await giaLapKhach(page);
    await page.route("**/api/chatbot", (route) => route.fulfill(jsonResponse({ reply: "Trả lời thử" })));
    await page.goto("/support");
    await moTabNhanVien(page);
    await page.locator(".chatbot-mode-tab", { hasText: "Hỗ trợ" }).click();
    await page.locator(".chatbot-input").fill("Hành lý bị hỏng thì làm sao?");
    await page.locator(".chatbot-input").press("Enter");
    await expect(page.locator(".chat-message-bot").last()).toContainText("Trả lời thử");
    await page.locator(".chatbot-input").fill("Cho tôi gặp nhân viên");
    await page.locator(".chatbot-input").press("Enter");
    await page.getByRole("button", { name: "Chat với nhân viên" }).click();
    await expect(oNhap(page)).toHaveValue("Hành lý bị hỏng thì làm sao?");
    await expect(oNhap(page)).toBeFocused();
    expect(may.daGui).toHaveLength(0);
  });

  test("đăng xuất thì xóa tin khỏi màn hình", async ({ page }) => {
    await dangNhap(page, ["customer.self_service"]);
    await giaLapLuong(page);
    const may = await giaLapKhach(page);
    may.cuoc = taoCuoc({ status: "ACTIVE", staffName: "Lan" });
    may.tin = [taoTin(1, "CUSTOMER", "Chuyện riêng của tôi")];
    await page.goto("/support");
    await moTabNhanVien(page);
    await expect(cacTin(page)).toHaveCount(1);
    await page.evaluate(() => {
      window.localStorage.removeItem("qlvmb.auth.session");
      window.dispatchEvent(new Event("qlvmb:auth-session-updated"));
    });
    await expect(page.locator("#chatbot-panel")).not.toContainText("Chuyện riêng của tôi");
    await expect(page.locator('#chatbot-panel a[href="/login"]')).toBeVisible();
  });

  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    test(`khung nhân viên dùng được ở ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await dangNhap(page, ["customer.self_service"]);
      await giaLapLuong(page);
      const may = await giaLapKhach(page);
      await page.goto("/support");
      await moTabNhanVien(page);
      await expect(oNhap(page)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("bat-dau.png") });

      may.cuoc = taoCuoc({ status: "ACTIVE", staffName: "Lan" });
      may.tin = Array.from({ length: 14 }, (_, i) =>
        taoTin(i + 1, i % 2 ? "STAFF" : "CUSTOMER", i === 13 ? "x".repeat(200) : `Tin nhắn số ${i + 1}`)
      );
      await page.reload();
      await moTabNhanVien(page);
      await expect(cacTin(page)).toHaveCount(14);
      const mauChu = await page.locator(".support-message-own").first().evaluate((tin) =>
        [tin, tin.querySelector("p")!].map((phan) => getComputedStyle(phan).color)
      );
      expect(mauChu[1]).toBe(mauChu[0]);
      const khung = (await page.locator("#chatbot-panel").boundingBox())!;
      for (const phan of [page.locator(".support-chat-send"), oNhap(page), cacTin(page).last(), page.locator(".chatbot-mode-tab").last()]) {
        await expect(phan).toBeInViewport();
        const hop = (await phan.boundingBox())!;
        expect(hop.x).toBeGreaterThanOrEqual(khung.x);
        expect(hop.x + hop.width).toBeLessThanOrEqual(khung.x + khung.width);
      }
      await page.screenshot({ path: testInfo.outputPath("tro-chuyen.png") });
    });
  }
});

function cuocNhanVien(extra: Record<string, unknown> = {}) {
  return {
    ...taoCuoc(),
    customerName: "Trần Quốc Bảo",
    customerEmail: "bao@example.com",
    lastMessagePreview: "Tôi muốn hoàn vé",
    lastMessageAt: bayGio(),
    assignedStaffId: null as number | null,
    assignedToMe: false,
    unreadCount: 1,
    bookingCode: "A6C2P1",
    ...extra
  };
}

async function giaLapNhanVien(page: Page, cuocDau = cuocNhanVien()) {
  const may = {
    cuoc: cuocDau,
    goi: [] as { body: unknown; duoi: string }[],
    loiKhiNhan: false,
    tin: [taoTin(1, "CUSTOMER", "Tôi muốn hoàn vé")]
  };
  await page.route(/\/api\/backoffice\/support\/conversations/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const duoi = url.pathname.split("/conversations")[1].replace("/5", "");

    if (request.method() === "GET" && url.pathname.endsWith("/conversations")) {
      const view = url.searchParams.get("view");
      const { assignedToMe, status } = may.cuoc;
      const khop = view === "waiting" ? status === "WAITING" : view === "mine" ? assignedToMe && status === "ACTIVE" : view === "closed" ? status === "CLOSED" : status !== "CLOSED";
      const items = khop ? [may.cuoc] : [];
      return route.fulfill(jsonResponse({ items, page: 0, totalPages: items.length, totalItems: items.length, waitingCount: status === "WAITING" ? 1 : 0, mineCount: assignedToMe && status === "ACTIVE" ? 1 : 0 }));
    }
    if (request.method() === "GET" && duoi === "/messages") {
      const afterId = Number(url.searchParams.get("afterId"));
      return route.fulfill(jsonResponse(may.tin.filter(({ id }) => id > afterId)));
    }
    if (request.method() === "GET") {
      return route.fulfill(jsonResponse(may.cuoc));
    }

    may.goi.push({ duoi, body: request.postDataJSON() });
    if (duoi === "/read") {
      may.cuoc.unreadCount = 0;
      return route.fulfill({ status: 204 });
    }
    if (duoi === "/messages") {
      const body = request.postDataJSON() as { body: string; clientMessageId: string };
      const tin = taoTin(may.tin.length + 1, "STAFF", body.body, body.clientMessageId);
      may.tin.push(tin);
      return route.fulfill(jsonResponse(tin));
    }
    if (duoi === "/claim" && may.loiKhiNhan) {
      may.loiKhiNhan = false;
      may.cuoc = { ...may.cuoc, status: "ACTIVE", staffName: "Minh", assignedStaffId: 22 };
      return route.fulfill(jsonResponse({ message: "Đã có nhân viên khác nhận cuộc trò chuyện này." }, 409));
    }
    const thayDoi: Record<string, Record<string, unknown>> = {
      "/claim": { status: "ACTIVE", staffName: "Lan", assignedStaffId: 21, assignedToMe: true },
      "/release": { status: "WAITING", staffName: null, assignedStaffId: null, assignedToMe: false },
      "/close": { status: "CLOSED", closedBy: "STAFF", closedAt: bayGio() }
    };
    may.cuoc = { ...may.cuoc, ...thayDoi[duoi] };
    return route.fulfill(jsonResponse(may.cuoc));
  });
  return may;
}

test.describe("nhân viên trả lời khách", () => {
  test.beforeEach(({ page }) => dangNhap(page, ["backoffice.support", "backoffice.sales"], 21));

  test("nhận, trả lời, trả lại rồi kết thúc", async ({ page }) => {
    const day = await giaLapLuong(page);
    const may = await giaLapNhanVien(page);
    await page.goto("/backoffice/support");
    await expect(page.getByRole("button", { name: "Chờ nhận (1)" })).toBeVisible();
    await page.locator(".support-conversation").click();
    await expect(page.locator(".support-message")).toHaveText(/Tôi muốn hoàn vé/);
    await expect(page.getByRole("link", { name: "A6C2P1" })).toHaveAttribute("href", "/backoffice/sales?bookingCode=A6C2P1");
    await expect(page.getByLabel("Trả lời Trần Quốc Bảo")).toHaveCount(0);

    await page.getByRole("button", { name: "Nhận cuộc này" }).click();
    await expect(page.getByRole("button", { name: "Của tôi (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(may.goi[0]).toEqual({ duoi: "/claim", body: { takeover: false } });
    await expect.poll(() => may.cuoc.unreadCount).toBe(0);
    // Lượt tải của tab trước về muộn không được ghi đè danh sách mới.
    await page.waitForTimeout(500);
    await expect(page.locator(".support-conversation")).toHaveCount(1);

    await page.getByLabel("Trả lời Trần Quốc Bảo").fill("Chào bạn, mình xem giúp nhé");
    await page.getByLabel("Trả lời Trần Quốc Bảo").press("Enter");
    await expect(page.locator(".support-message")).toHaveCount(2);
    await expect(page.getByLabel("Trả lời Trần Quốc Bảo")).toHaveValue("");

    may.tin.push(taoTin(3, "CUSTOMER", "Cảm ơn bạn"));
    await day("MESSAGE");
    await expect(page.locator(".support-message")).toHaveCount(3, { timeout: 2000 });

    await page.getByRole("button", { name: "Trả lại hàng chờ" }).click();
    await expect(page.getByRole("button", { name: "Chờ nhận (1)" })).toBeVisible();
    await page.getByRole("button", { name: "Nhận cuộc này" }).click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Kết thúc", exact: true }).click();
    await expect(page.locator(".support-detail-customer")).toContainText("Nhân viên đã kết thúc");
    await expect(page.getByLabel("Trả lời Trần Quốc Bảo")).toHaveCount(0);
  });

  test("người khác nhận trước thì thấy lý do và nhận thay được", async ({ page }) => {
    await giaLapLuong(page);
    const may = await giaLapNhanVien(page);
    may.loiKhiNhan = true;
    await page.goto("/backoffice/support");
    await page.locator(".support-conversation").click();
    await page.getByRole("button", { name: "Nhận cuộc này" }).click();
    await expect(page.locator(".support-desk-error")).toContainText("Đã có nhân viên khác nhận");
    await expect(page.locator(".support-detail-customer")).toContainText("Minh đang nhận");

    page.once("dialog", (dialog) => dialog.dismiss());
    await page.getByRole("button", { name: "Nhận thay" }).click();
    expect(may.goi.filter(({ duoi }) => duoi === "/claim")).toHaveLength(1);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Nhận thay" }).click();
    await expect(page.locator(".support-detail-customer")).toContainText("Bạn đang nhận");
    expect(may.goi.filter(({ duoi }) => duoi === "/claim").at(-1)?.body).toEqual({ takeover: true });
  });

  test("báo tin mới khi nhân viên đang ở trang khác", async ({ page }) => {
    const day = await giaLapLuong(page);
    await giaLapNhanVien(page);
    await page.goto("/backoffice");
    await expect(page.locator("main")).toBeVisible();
    await expect(async () => day("MESSAGE")).toPass();
    await expect(page.getByText("Khách hàng đang chờ trả lời")).toBeVisible();
  });

  test("báo tin mới khi nhân viên đang ở mục Email vé", async ({ page }) => {
    const day = await giaLapLuong(page);
    await giaLapNhanVien(page);
    await page.goto("/backoffice/support");
    await expect(page.locator(".support-conversation")).toBeVisible();
    await page.getByRole("button", { name: "Email vé", exact: true }).click();
    await day("MESSAGE");
    await expect(page.getByText("Khách hàng đang chờ trả lời")).toBeVisible();
  });

  test("lỗi tải danh sách thì cho thử lại", async ({ page }) => {
    await giaLapLuong(page);
    await giaLapNhanVien(page);
    let hong = true;
    await page.route("**/api/backoffice/support/conversations?**", (route) =>
      hong ? route.fulfill(jsonResponse({ message: "Máy chủ đang bận." }, 503)) : route.fallback()
    );
    await page.goto("/backoffice/support");
    await expect(page.locator(".support-desk-empty[role=alert]")).toContainText("Máy chủ đang bận");
    hong = false;
    await page.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.locator(".support-conversation")).toBeVisible();
  });

  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    test(`trang trò chuyện không tràn ở ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await giaLapLuong(page);
      await giaLapNhanVien(page, cuocNhanVien({ status: "ACTIVE", assignedToMe: true, staffName: "Lan", customerEmail: `${"a".repeat(60)}@example.com` }));
      await page.goto("/backoffice/support");
      await page.getByRole("button", { name: "Đang mở" }).click();
      await page.screenshot({ path: testInfo.outputPath("danh-sach.png") });
      await page.locator(".support-conversation").click();
      const nutGui = page.locator(".support-reply button");
      await nutGui.scrollIntoViewIfNeeded();
      await expect(nutGui).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: testInfo.outputPath("chi-tiet.png") });
      if (viewport.width <= 900) {
        await page.getByRole("button", { name: "Danh sách", exact: true }).click();
        await expect(page.locator(".support-conversation")).toBeVisible();
      }
    });
  }
});
