import { expect, test } from "@playwright/test";

import { jsonResponse, seedAuthSession } from "./e2e-helpers";

const publicRoutes = [
  "/",
  "/search",
  "/blog",
  "/support",
  "/login",
  "/manage-booking",
  "/check-in",
  "/flight-status"
] as const;

for (const route of publicRoutes) {
  test(`${route} không tràn ngang và có đúng một tiêu đề chính`, async ({ page }) => {
    await page.goto(route, { waitUntil: "domcontentloaded" });

    await expect(page.locator("main")).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);

    const dimensions = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth
    }));

    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
  });
}

test("header mobile mở menu, thể hiện trang hiện tại và đóng bằng Escape", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"));

  await page.goto("/support", { waitUntil: "domcontentloaded" });
  const menuButton = page.getByRole("button", { name: "Mở menu điều hướng" });
  await menuButton.click();

  const drawer = page.getByRole("dialog", { name: "Điều hướng" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Hỗ trợ", exact: true })).toHaveAttribute(
    "aria-current",
    "page"
  );

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test("HoloCraft có lối tắt phù hợp trên header desktop và menu di động", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const viewportWidth = page.viewportSize()?.width ?? 0;
  const accessibleName = "Mở HoloCraft 3D trong tab mới";

  if (viewportWidth > 1200) {
    const nav = page.locator(".desktop-main-nav");
    const more = nav.getByRole("button", { name: "Tiện ích" });
    await expect(nav.getByRole("link")).toHaveCount(3);
    await more.press("Enter");
    const link = nav.getByRole("link", { name: accessibleName });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "https://holo-craft.bincrydev.id.vn/");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(link).toHaveCSS("display", /flex/);
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name: "Cẩm nang" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await expect(link).toBeHidden();
    await more.click();
    await page.locator("h1").click();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    await nav.getByRole("link", { name: "Hỗ trợ" }).click();
    await expect(page).toHaveURL(/\/support$/);
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await page.locator(".site-header .brand").click();
    await expect(page).toHaveURL("/");

    for (const width of [881, 900, 1024, 1101, 1160, 1161, 1180, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator(".desktop-main-nav")).toBeHidden();
      const menuButton = page.getByRole("button", { name: "Mở menu điều hướng" });
      await expect(menuButton).toBeVisible();
      await menuButton.click();
      await expect(page.getByRole("dialog", { name: "Điều hướng" }).getByRole("link", { name: accessibleName })).toBeVisible();
      await page.getByRole("dialog", { name: "Điều hướng" }).getByRole("button", { name: "Đóng menu điều hướng" }).click();
    }

    for (const width of [1201, 1210, 1240, 1280, 1301, 1366, 1400, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.locator(".site-header").evaluate((header) => {
        const brand = header.querySelector(".nav-brand-stack")!.getBoundingClientRect();
        const nav = header.querySelector(".desktop-main-nav")!;
        const navBounds = nav.getBoundingClientRect();
        const actions = header.querySelector(".nav-row-actions")!.getBoundingClientRect();
        return {
          brandRight: brand.right,
          navLeft: navBounds.left,
          navRight: navBounds.right,
          actionsLeft: actions.left,
          navContentFits: nav.scrollWidth <= nav.clientWidth + 1,
          pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
        };
      });
      expect(layout.brandRight, `Logo đè menu ở ${width}px`).toBeLessThanOrEqual(layout.navLeft + 1);
      expect(layout.navRight, `Menu đè cụm tác vụ ở ${width}px`).toBeLessThanOrEqual(layout.actionsLeft + 1);
      expect(layout.navContentFits, `Link HoloCraft làm tràn thanh menu ở ${width}px`).toBe(true);
      expect(layout.pageFits, `Trang bị tràn ngang ở ${width}px`).toBe(true);
    }
    return;
  }

  await page.getByRole("button", { name: "Mở menu điều hướng" }).click();
  const drawer = page.getByRole("dialog", { name: "Điều hướng" });
  const link = drawer.getByRole("link", { name: accessibleName });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "https://holo-craft.bincrydev.id.vn/");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  expect(await link.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
});

test("trang chủ giữ lối quản lý đặt chỗ và chỉ có một lối tìm chuyến trong menu", async ({ page }) => {
  // Menu sẵn sàng trước khi WebKit tải xong toàn bộ tài nguyên trên trang.
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".home-hero-manage-link")).toBeVisible();
  await expect(page.locator(".home-hero-manage-link")).toHaveAttribute("href", "/manage-booking");
  await expect(page.getByText("CI/CD Demo", { exact: true })).toHaveCount(0);
  const header = page.locator(".site-header");
  if (await header.locator(".mobile-menu-button").isVisible()) {
    await header.locator(".mobile-menu-button").click();
    await expect(page.getByRole("dialog", { name: "Điều hướng" })).toBeVisible();
  }
  await expect(header.getByRole("link", { name: "Tìm chuyến bay" })).toHaveAttribute("href", "/search");
  await expect(header.locator('a[href="/search"]:visible')).toHaveCount(1);
});

test("ô tìm chuyến và nút đảo chiều thẳng hàng khi đổi loại hành trình", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name.includes("mobile");
  const widths = mobile ? [320, 390, 640] : [820, 821, 1181, 1440];
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const form = page.locator(".search-panel");
  const pair = form.locator(".route-pair");
  const swap = pair.getByRole("button", { name: "Đảo chiều" });
  const airports = pair.locator("input");
  const origin = await airports.first().inputValue();
  const destination = await airports.last().inputValue();
  await swap.click();
  await expect(airports.first()).toHaveValue(destination);
  await expect(airports.last()).toHaveValue(origin);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const trip of ["Một chiều", "Khứ hồi"]) {
      await form.getByRole("button", { name: trip, exact: true }).click();
      const metrics = await form.evaluate((panel) => {
        const boxes = (selector: string) => Array.from(panel.querySelectorAll(selector), (element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height, cx: x + width / 2, cy: y + height / 2 };
        });
        return {
          routes: boxes(".route-field input"),
          swap: boxes(".swap-button")[0],
          toggles: boxes(".toggle"),
          fields: boxes(".field-grid input[type=text], .passenger-selector-trigger"),
          overflow: panel.scrollWidth - panel.clientWidth
        };
      });
      const [from, to] = metrics.routes;
      const [first, second] = metrics.fields;
      const [oneWay, roundTrip] = metrics.toggles;
      expect(Math.abs(oneWay.y - roundTrip.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(oneWay.width - roundTrip.width)).toBeLessThanOrEqual(1);
      expect(metrics.overflow).toBeLessThanOrEqual(1);
      expect(metrics.fields).toHaveLength(trip === "Khứ hồi" ? 3 : 2);
      for (const field of metrics.fields) {
        expect(Math.abs(field.height - first.height)).toBeLessThanOrEqual(1);
      }
      if (width > 820) {
        expect(Math.abs(from.cy - metrics.swap.cy)).toBeLessThanOrEqual(1);
        expect(Math.abs(to.cy - metrics.swap.cy)).toBeLessThanOrEqual(1);
        expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
      } else {
        expect(Math.abs(from.cx - metrics.swap.cx)).toBeLessThanOrEqual(1);
        expect(Math.abs(to.cx - metrics.swap.cx)).toBeLessThanOrEqual(1);
      }
    }
  }
});

test("tìm lại chuyến bay: ngày và hành khách đồng đều, tuyến gợi ý không bị cắt", async ({ page }) => {
  await page.goto("/search", { waitUntil: "domcontentloaded" });
  const form = page.locator(".search-toolbar-card");
  await form.getByRole("button", { name: "Khứ hồi", exact: true }).click();
  for (const width of [320, 390, 820, 821, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await form.locator(".search-toolbar-detail-grid input[type=text], .passenger-selector-trigger")
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(3);
    for (const box of boxes.slice(1)) {
      expect(Math.abs(box.height - boxes[0].height)).toBeLessThanOrEqual(1);
      const axis = width > 820 ? "y" : "x";
      expect(Math.abs(box[axis] - boxes[0][axis])).toBeLessThanOrEqual(1);
    }
    const chips = form.locator(".search-preset-chips");
    await expect(chips.locator("button").first()).toBeVisible();
    expect(await chips.evaluate((list) => list.scrollWidth <= list.clientWidth + 1 &&
      Array.from(list.children).every((chip) => chip.getBoundingClientRect().height >= 44 &&
        chip.scrollWidth <= chip.clientWidth + 1 && getComputedStyle(chip).whiteSpace === "nowrap")
    )).toBe(true);
  }
});

test("nút tra cứu chuyến bay ngang hàng với ô mã và lịch", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop");
  await page.goto("/flight-status", { waitUntil: "domcontentloaded" });
  const grid = page.locator(".lookup-card .compact-grid");
  await expect(grid).toBeVisible();
  for (const width of [769, 821, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [code, date, submit] = await grid.locator("input:not(.date-input-native-proxy), .button")
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
    for (const input of [code, date]) {
      expect(Math.abs(submit.y - input.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(submit.height - input.height)).toBeLessThanOrEqual(1);
    }
  }
});

test("bố cục vẫn dùng được ở màn hình 320px và mobile landscape", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-mobile");

  for (const viewport of [
    { width: 320, height: 720 },
    { width: 844, height: 390 }
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/search", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1")).toHaveCount(1);

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(hasOverflow).toBe(false);
  }
});

test("trợ lý AI nằm ngoài luồng nội dung trên mobile, không che form", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"));

  for (const route of ["/search", "/login", "/manage-booking", "/check-in", "/flight-status"]) {
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      await page.goto(route, { waitUntil: "domcontentloaded" });
      const bounds = await page.evaluate(() => {
        const main = document.querySelector("main")!.getBoundingClientRect();
        const assistant = document.querySelector<HTMLElement>(".chatbot-root")!;
        const footer = document.querySelector("footer")!.getBoundingClientRect();
        const assistantBounds = assistant.getBoundingClientRect();

        return {
          position: getComputedStyle(assistant).position,
          mainBottom: main.bottom + window.scrollY,
          assistantTop: assistantBounds.top + window.scrollY,
          assistantBottom: assistantBounds.bottom + window.scrollY,
          footerTop: footer.top + window.scrollY
        };
      });

      expect(bounds.position, `chatbot không được fixed ở ${viewport.width}px`).not.toBe("fixed");
      expect(bounds.assistantTop).toBeGreaterThanOrEqual(bounds.mainBottom);
      expect(bounds.footerTop).toBeGreaterThanOrEqual(bounds.assistantBottom);
    }
  }
});

test("các thao tác chính và phân hệ backoffice có vùng chạm đủ lớn trên mobile", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"));

  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/search", { waitUntil: "domcontentloaded" });
    for (const selector of [".date-input-picker-button", ".search-panel .toggle", ".filter-head .text-button"]) {
      const target = page.locator(selector).first();
      if (await target.isVisible()) {
        const bounds = await target.boundingBox();
        expect(bounds?.width, `${selector} rộng chưa đủ ở ${viewport.width}px`).toBeGreaterThanOrEqual(44);
        expect(bounds?.height, `${selector} cao chưa đủ ở ${viewport.width}px`).toBeGreaterThanOrEqual(44);
      }
    }

    await page.goto("/support", { waitUntil: "domcontentloaded" });
    const faqToggle = page.locator(".support-faq-toggle").first();
    const faqBounds = await faqToggle.boundingBox();
    expect(faqBounds?.height, `FAQ khó chạm ở ${viewport.width}px`).toBeGreaterThanOrEqual(44);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const manageBooking = page.locator(".home-hero-manage-link");
    if (await manageBooking.isVisible()) {
      const bounds = await manageBooking.boundingBox();
      expect(bounds?.height, `lối tắt quản lý đặt chỗ khó chạm ở ${viewport.width}px`).toBeGreaterThanOrEqual(44);
    }
  }

  await seedAuthSession(page, {
    displayName: "Nhân viên vận hành",
    email: "bincry2006@gmail.com",
    permissions: ["backoffice.operations"],
    roles: ["operations_staff"],
    mockMyNotifications: true
  });
  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/backoffice/operations", { waitUntil: "domcontentloaded" });
    const activeLink = page.locator(".backoffice-module-nav-link[aria-current='page']");
    await expect(activeLink).toBeVisible();
    const navBounds = await activeLink.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const container = element.parentElement!.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, containerLeft: container.left, containerRight: container.right, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
    });
    expect(navBounds.left, `phân hệ active bị khuất bên trái ở ${viewport.width}px`).toBeGreaterThanOrEqual(navBounds.containerLeft - 1);
    expect(navBounds.right, `phân hệ active bị khuất bên phải ở ${viewport.width}px`).toBeLessThanOrEqual(navBounds.containerRight + 1);
    expect(navBounds.scrollWidth, `chữ phân hệ active bị cắt ở ${viewport.width}px`).toBeLessThanOrEqual(navBounds.clientWidth + 1);
    expect(navBounds.bottom - navBounds.top).toBeGreaterThanOrEqual(44);

    const localNav = page.locator(".backoffice-local-nav");
    await localNav.getByRole("link", { name: "Tạo voucher mới", exact: true }).click();
    const stickyNavBounds = await page.evaluate(() => {
      const moduleNav = document.querySelector(".backoffice-module-nav")!.getBoundingClientRect();
      const localNavBounds = document.querySelector(".backoffice-local-nav")!.getBoundingClientRect();
      return {
        moduleBottom: moduleNav.bottom,
        localTop: localNavBounds.top,
        localBottom: localNavBounds.bottom,
        targetTop: document.querySelector("#operations-create-voucher")!.getBoundingClientRect().top
      };
    });
    expect(stickyNavBounds.localTop, `thanh điều hướng con bị đè lên thanh phân hệ ở ${viewport.width}px`)
      .toBeGreaterThanOrEqual(stickyNavBounds.moduleBottom - 1);
    expect(stickyNavBounds.localBottom - stickyNavBounds.localTop, `điều hướng con chiếm quá nhiều chiều cao ở ${viewport.width}px`)
      .toBeLessThanOrEqual(72);
    await expect.poll(async () => page.evaluate(() => {
      const localNavBounds = document.querySelector(".backoffice-local-nav")!.getBoundingClientRect();
      const targetTop = document.querySelector("#operations-create-voucher")!.getBoundingClientRect().top;
      return targetTop - localNavBounds.bottom;
    })).toBeGreaterThanOrEqual(8);
  }
});

test("bộ lọc tìm vé và FAQ không bóp chữ hoặc cắt chip trên mobile", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"));

  await page.goto("/search", { waitUntil: "domcontentloaded" });
  const clearFilters = page.getByRole("button", { name: "Xóa bộ lọc" });
  await expect(clearFilters).toBeVisible();
  await expect(clearFilters).toHaveCSS("white-space", "nowrap");
  const filterBounds = await clearFilters.evaluate((button) => {
    const buttonRect = button.getBoundingClientRect();
    const headRect = button.parentElement!.getBoundingClientRect();
    return { buttonLeft: buttonRect.left, buttonRight: buttonRect.right, headLeft: headRect.left, headRight: headRect.right };
  });
  expect(filterBounds.buttonLeft).toBeGreaterThanOrEqual(filterBounds.headLeft);
  expect(filterBounds.buttonRight).toBeLessThanOrEqual(filterBounds.headRight + 1);

  await page.goto("/support", { waitUntil: "domcontentloaded" });
  const categories = page.locator(".support-faq-category-list");
  const categoryBounds = await categories.evaluate((list) => {
    const listRect = list.getBoundingClientRect();
    return {
      scrollWidth: list.scrollWidth,
      clientWidth: list.clientWidth,
      items: Array.from(list.children).map((item) => {
        const rect = item.getBoundingClientRect();
        return { left: rect.left, right: rect.right, height: rect.height };
      }),
      left: listRect.left,
      right: listRect.right
    };
  });
  expect(categoryBounds.scrollWidth).toBeLessThanOrEqual(categoryBounds.clientWidth + 1);
  for (const item of categoryBounds.items) {
    expect(item.left).toBeGreaterThanOrEqual(categoryBounds.left - 1);
    expect(item.right).toBeLessThanOrEqual(categoryBounds.right + 1);
    expect(item.height).toBeGreaterThanOrEqual(44);
  }
});

test("menu hồ sơ nhân viên không tự đóng khi cuộn drawer mobile và chỉ có một lối vào Backoffice", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"));

  await seedAuthSession(page, {
    displayName: "Nhân viên vận hành",
    permissions: ["backoffice.operations"],
    roles: ["operations_staff"],
    mockMyNotifications: true
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Mở menu điều hướng" }).click();

  const drawer = page.getByRole("dialog", { name: "Điều hướng" });
  const surface = drawer.locator(".ui-overlay-surface");
  await expect(drawer).toBeVisible();
  const trigger = drawer.getByRole("button", { name: "Vận hành" });
  await surface.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await trigger.tap();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");

  const accountMenu = drawer.locator(".account-menu-panel");
  await expect(accountMenu).toBeVisible();
  await expect(accountMenu.getByRole("menuitem", { name: "Thông tin cá nhân" })).toBeVisible();
  await expect(accountMenu.getByRole("menuitem", { name: "Backoffice" })).toHaveCount(1);
  await expect(accountMenu.getByRole("menuitem", { name: "Backoffice" })).toBeInViewport();
  for (const action of await accountMenu.locator("a, button").all()) {
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(drawer.locator(".mobile-drawer-actions > .button", { hasText: "Backoffice" })).toHaveCount(0);

  const initialScroll = await surface.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight
  }));
  expect(initialScroll.scrollHeight).toBeGreaterThan(initialScroll.clientHeight);

  await surface.dispatchEvent("pointerdown", {
    bubbles: true,
    pointerType: "touch"
  });
  await expect(accountMenu).toBeVisible();

  const scrollPosition = await surface.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    return {
      scrollTop: element.scrollTop,
      surface: element.getBoundingClientRect().toJSON(),
      logoutButton: element.querySelector<HTMLElement>(".account-menu-logout")!.getBoundingClientRect().toJSON()
    };
  });
  expect(scrollPosition.scrollTop).toBeGreaterThan(0);
  expect(scrollPosition.logoutButton.top).toBeGreaterThanOrEqual(scrollPosition.surface.top - 1);
  expect(scrollPosition.logoutButton.bottom).toBeLessThanOrEqual(scrollPosition.surface.bottom + 1);
  await expect(accountMenu).toBeVisible();
});

test("vuốt nhanh trong menu ngang rồi chạm Vận hành một lần", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-mobile");
  await page.setViewportSize({ width: 844, height: 390 });
  await seedAuthSession(page, {
    roles: ["operations_staff"], permissions: ["backoffice.operations"], mockMyNotifications: true
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Mở menu điều hướng" }).tap();
  const trigger = page.getByRole("dialog").getByRole("button", { name: "Vận hành" });
  await expect(trigger).toBeVisible();
  const touch = await page.context().newCDPSession(page);
  const swipe = async (x: number, y: number, step: number) => {
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 7; i++) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + i * step }] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(677, 360, -44);
  await expect(trigger).toBeInViewport({ ratio: 1 });
  const bounds = (await trigger.boundingBox())!;
  await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await trigger.tap();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  const closed = (await trigger.boundingBox())!;
  await swipe(closed.x + 40, closed.y + 12, -12);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("trợ lý không chặn bộ lọc và lịch ở 1024px", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop");
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/search");
  const clear = page.getByRole("button", { name: "Xóa bộ lọc" });
  const timeSlot = page.locator(".search-filter-section .filter-chip-button").first();
  await timeSlot.click();
  await expect(timeSlot).toHaveClass(/\bactive\b/);
  await clear.click();
  await expect(timeSlot).not.toHaveClass(/\bactive\b/);
  await expect(page.locator(".chatbot-root")).not.toHaveCSS("position", "fixed");
  await expect(page.locator(".chatbot-button")).toHaveAttribute("aria-expanded", "false");
  const form = await page.locator(".search-toolbar-card").boundingBox();
  const filters = await page.locator(".filter-card").boundingBox();
  expect(filters!.y - form!.y - form!.height).toBeGreaterThanOrEqual(16);
  await page.setViewportSize({ width: 1537, height: 768 });
  const largeText = await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  const chat = await page.locator(".chatbot-button").boundingBox();
  const toolbar = await page.locator(".search-toolbar-card").boundingBox();
  expect(chat!.x).toBeGreaterThanOrEqual(toolbar!.x + toolbar!.width);
  await largeText.evaluate((style) => style.parentNode?.removeChild(style));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator(".passenger-selector-trigger").click();
  await expect(page.locator(".passenger-stepper-button").first()).toBeVisible();
  for (const button of await page.locator(".passenger-stepper-button").all()) {
    const bounds = await button.boundingBox();
    expect(Math.min(bounds!.width, bounds!.height)).toBeGreaterThanOrEqual(44);
  }

  await seedAuthSession(page, { roles: ["operations_staff"], permissions: ["backoffice.admin"] });
  await page.goto("/backoffice/audit");
  await page.setViewportSize({ width: 1024, height: 768 });
  const calendar = page.locator("label").filter({ hasText: "Đến ngày" }).locator(".date-input-picker-button");
  await calendar.click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".chatbot-button")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".chatbot-root")).not.toHaveCSS("position", "fixed");
});

test("CSKH có quyền thấy CMS từ tổng quan và thanh điều hướng", async ({ page }) => {
  await seedAuthSession(page, {
    roles: ["customer_support"], permissions: ["backoffice.support", "backoffice.cms"]
  });
  await page.goto("/backoffice");
  await page.locator('main a[href="/backoffice/cms"]').first().click();
  await expect(page.locator('.backoffice-module-nav a[href="/backoffice/cms"]')).toHaveAttribute("aria-current", "page");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 });
    const columns = page.locator(".cms-footer-preview");
    await expect(columns).toBeVisible();
    expect(await columns.evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length)).toBe(1);
    const editor = page.locator(".cms-editor-grid").first();
    await expect(editor).toBeVisible();
    await expect(editor.locator("select").first()).toBeVisible();
    expect(await editor.evaluate((grid) => Array.from(grid.querySelectorAll("select")).every(
      (select) => Math.abs(select.getBoundingClientRect().width - grid.clientWidth) <= 1
    ))).toBe(true);
  }
});

test("doanh thu tải mới đúng kỳ, không lỗi khởi tạo hoặc lộ liên kết CMS", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes("tablet"));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await seedAuthSession(page, {
    roles: ["operations_staff"], permissions: ["backoffice.operations"], mockMyNotifications: true
  });
  await page.route("**/api/notifications/stream", (route) => route.fulfill(jsonResponse({}, 403)));
  await page.route("**/api/backoffice/operations/revenue**", (route) => route.fulfill(jsonResponse({
    granularity: "day", periodLabel: "Kỳ kiểm thử", generatedAt: "2026-12-16T12:00:00Z",
    totalRevenue: 0, paidAmount: 0, refundedAmount: 0, soldTicketCount: 0, refundedTicketCount: 0, buckets: []
  })));
  await page.goto("/backoffice");
  await expect(page.locator('main a[href="/backoffice/operations"]').first()).toBeVisible();
  await expect(page.locator('main a[href="/backoffice/cms"]')).toHaveCount(0);
  await page.goto("/backoffice/revenue");
  for (let i = 0; i < 3; i++) {
    if (i) await page.reload();
    await expect(page.locator(".revenue-toolbar")).toContainText("Kỳ kiểm thử");
    await expect(page.locator('.backoffice-module-nav a[href="/backoffice/cms"]')).toHaveCount(0);
    await expect(page.locator(".revenue-range-grid input[type=text]").first()).not.toHaveValue("");
    expect((await page.locator(".revenue-segmented-control button").first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(errors).toEqual([]);
});

test("thẻ voucher và nhật ký dài nằm gọn trên màn hình hẹp", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes("tablet"));
  await seedAuthSession(page, {
    roles: ["operations_staff"], permissions: ["backoffice.operations", "backoffice.admin"]
  });
  await page.route("**/api/backoffice/operations/vouchers**", (route) => route.fulfill(jsonResponse({
    queryEmail: null, queryCode: null, queryStatus: null,
    vouchers: [{
      voucherId: 1, userId: 1, memberEmail: "demo@example.com", memberDisplayName: "Hội viên",
      voucherCode: "DEMO", title: "Ưu đãi", description: "Kiểm thử", discountAmount: 50000,
      currency: "VND", status: "AVAILABLE", expiresAt: "2030-12-31T16:59:00Z", usedAt: null, bookingCode: null
    }]
  })));
  await page.goto("/backoffice/operations");
  const expiry = page.locator(".voucher-edit-grid .date-input-shell input[type=text]");
  await expect(expiry).toBeVisible();
  const picker = page.locator(".voucher-edit-grid .date-input-picker-button");
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 740 });
    const value = "31/12/2031 23:59";
    await expiry.fill(value);
    await expiry.blur();
    await expect(expiry).toHaveValue(value);
    await picker.click({ trial: true });
    expect(await expiry.evaluate((input) => input.scrollWidth - input.clientWidth)).toBeLessThanOrEqual(1);
    expect((await expiry.boundingBox())!.width).toBeGreaterThan(198);
  }

  await page.route("**/api/admin/users", (route) => route.fulfill(jsonResponse([])));
  await page.route("**/api/admin/dashboard", (route) => route.fulfill(jsonResponse({
    metrics: [], modules: [], auditTrail: [{
      id: 1, actor: "staff".repeat(10) + "@example.com", action: "Kiểm tra", target: "X".repeat(100), time: "16/12/2026 12:00"
    }]
  })));
  await page.goto("/backoffice/admin");
  const card = page.locator("#admin-audit-trail .admin-nested-card").first();
  await expect(card).toBeVisible();
  const remove = card.getByRole("button", { name: "Xóa nhật ký" });
  const confirmations: string[] = [];
  page.on("dialog", async (dialog) => {
    confirmations.push(dialog.message());
    await dialog.dismiss();
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await card.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    const button = await remove.boundingBox();
    expect(button!.x).toBeGreaterThanOrEqual(0);
    expect(button!.x + button!.width).toBeLessThanOrEqual(width);
    await remove.click();
    expect(confirmations.pop()).toContain("Xóa nhật ký");
    await expect(card).toBeVisible();
  }
});
