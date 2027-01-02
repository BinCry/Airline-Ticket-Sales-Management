import { expect, test, type Page } from "@playwright/test";

import { jsonResponse, seedAuthSession, taoThoiDiemTuongLai } from "./e2e-helpers";

type CmsEntry = Record<string, unknown> & { id: number; title: string; published: boolean; archived: boolean };

function taoMuc(id: number, title: string, published = false): CmsEntry {
  return {
    id, section: "article", title, subtitle: null, cta: null, category: "Hành lý", summary: "Tóm tắt",
    locale: "vi", sortOrder: id * 10, published, archived: false,
    createdAt: taoThoiDiemTuongLai(-120), updatedAt: taoThoiDiemTuongLai(-60)
  };
}

async function moTrangBienTap(page: Page) {
  await seedAuthSession(page, {
    roles: ["customer_support"], permissions: ["backoffice.cms"], mockMyNotifications: true
  });
  const api = {
    entries: [taoMuc(1, "Mục một"), taoMuc(2, "Mục hai")],
    writes: [] as string[],
    failMethod: null as string | null
  };
  await page.route(/\/api\/backoffice\/cms\/homepage(?:\/.*)?$/, async (route) => {
    const request = route.request();
    const method = request.method();
    const [, id, action] = new URL(request.url()).pathname.match(/homepage(?:\/(\d+))?(?:\/(\w+))?$/) ?? [];
    if (method !== "GET") api.writes.push(`${method} ${id ?? ""} ${action ?? ""}`.trim());
    if (method === api.failMethod) {
      await route.fulfill(jsonResponse({ message: "Máy chủ đang bận." }, 500));
      return;
    }
    if (method === "GET") {
      await route.fulfill(jsonResponse({ banners: [], articles: [], faqCards: [], entries: api.entries }));
      return;
    }
    const entry = api.entries.find((item) => item.id === Number(id))!;
    if (action === "publish") entry.published = true;
    else Object.assign(entry, request.postDataJSON());
    await route.fulfill(jsonResponse(entry));
  });
  await page.goto("/backoffice/cms");
  const muc = (index: number) => page.locator(".cms-table-card .stack-list > article").nth(index);
  await expect(muc(1).getByLabel("Tiêu đề")).toHaveValue("Mục hai");
  return { api, muc };
}

test("biên tập: lưu một mục vẫn giữ phần đang sửa ở mục khác", async ({ page }) => {
  const { api, muc } = await moTrangBienTap(page);
  await muc(0).getByLabel("Tiêu đề").fill("Mục một đang sửa");
  await muc(1).getByLabel("Tiêu đề").fill("Mục hai đã sửa");
  await muc(1).getByRole("button", { name: "Lưu chỉnh sửa" }).click();

  await expect(muc(1).getByRole("heading")).toHaveText("Mục hai đã sửa");
  await expect(muc(0).getByLabel("Tiêu đề")).toHaveValue("Mục một đang sửa");
  expect(api.writes).toEqual(["PATCH 2"]);
});

test("biên tập: phát hành lưu phần đang sửa trước", async ({ page }) => {
  const { api, muc } = await moTrangBienTap(page);
  await muc(0).getByLabel("Tiêu đề").fill("Bản mới");
  await muc(0).getByRole("button", { name: "Phát hành", exact: true }).click();

  await expect(muc(0).getByRole("heading")).toHaveText("Bản mới");
  await expect(muc(0)).toContainText("Đang phát hành");
  expect(api.writes).toEqual(["PATCH 1", "POST 1 publish"]);

  await muc(1).getByRole("button", { name: "Phát hành", exact: true }).click();
  await expect(muc(1)).toContainText("Đang phát hành");
  expect(api.writes.slice(2)).toEqual(["POST 2 publish"]);
});

test("biên tập: lưu trước khi phát hành bị lỗi thì không phát hành và giữ bản nháp", async ({ page }) => {
  const { api, muc } = await moTrangBienTap(page);
  await muc(0).getByLabel("Tiêu đề").fill("Bản mới");
  api.failMethod = "PATCH";
  await muc(0).getByRole("button", { name: "Phát hành", exact: true }).click();

  await expect(page.locator(".booking-inline-error")).toContainText("Máy chủ đang bận.");
  await expect(muc(0).getByLabel("Tiêu đề")).toHaveValue("Bản mới");
  expect(api.writes).toEqual(["PATCH 1"]);
});

test("biên tập: tải lại lỗi hay thành công đều giữ phần đang sửa", async ({ page }) => {
  const { api, muc } = await moTrangBienTap(page);
  await muc(0).getByLabel("Tiêu đề").fill("Đang sửa dở");
  api.failMethod = "GET";
  await page.getByRole("button", { name: "Tải lại nội dung" }).click();
  await expect(page.locator(".booking-inline-error")).toContainText("Máy chủ đang bận.");
  await expect(muc(0).getByLabel("Tiêu đề")).toHaveValue("Đang sửa dở");

  api.failMethod = null;
  api.entries[1].title = "Mục hai từ máy chủ";
  await page.getByRole("button", { name: "Tải lại nội dung" }).click();
  await expect(muc(1).getByLabel("Tiêu đề")).toHaveValue("Mục hai từ máy chủ");
  await expect(muc(0).getByLabel("Tiêu đề")).toHaveValue("Đang sửa dở");
});

test("biên tập: tải lần đầu lỗi không báo nhầm là chưa có nội dung", async ({ page }) => {
  await seedAuthSession(page, {
    roles: ["customer_support"], permissions: ["backoffice.cms"], mockMyNotifications: true
  });
  await page.route("**/api/backoffice/cms/homepage", (route) =>
    route.fulfill(jsonResponse({ message: "Máy chủ đang bận." }, 500)));
  await page.goto("/backoffice/cms");
  await expect(page.locator(".cms-table-card")).toContainText("Chưa tải được nội dung");
  await expect(page.locator(".cms-table-card")).not.toContainText("Chưa có nội dung");
});

// Bấm Hủy thì không gọi API; bấm Đồng ý thì gọi đúng một lần.
async function kiemTraHoiLai(page: Page, writes: string[], buttonName: string, noiDung: RegExp) {
  const button = page.getByRole("button", { name: buttonName, exact: true });
  const messages: string[] = [];
  let dongY = false;
  page.on("dialog", async (dialog) => {
    messages.push(dialog.message());
    if (dongY) await dialog.accept();
    else await dialog.dismiss();
  });
  await button.click();
  await expect.poll(() => messages.length).toBe(1);
  expect(messages[0]).toMatch(noiDung);
  await expect(button).toBeEnabled();
  expect(writes).toEqual([]);

  dongY = true;
  await button.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(messages).toHaveLength(2);
}

for (const { ten, action, noiDung } of [
  { ten: "Duyệt hoàn tiền", action: "approve", noiDung: /Duyệt hoàn.*1\.490\.000.*A6C2P1/ },
  { ten: "Từ chối", action: "reject", noiDung: /Từ chối.*A6C2P1/ }
]) {
  test(`hoàn vé: "${ten}" phải hỏi lại`, async ({ page }) => {
    await seedAuthSession(page, {
      roles: ["customer_support"], permissions: ["backoffice.finance"], mockMyNotifications: true
    });
    const refund = {
      id: 55, bookingCode: "A6C2P1", bookingStatus: "refund_pending", contactName: "Nguyễn Văn A",
      reason: "Đổi kế hoạch", refundAmount: 1490000, status: "pending", createdAt: taoThoiDiemTuongLai(-60)
    };
    const writes: string[] = [];
    await page.route(/\/api\/backoffice\/finance\/refunds/, async (route) => {
      if (route.request().method() === "GET") {
        await route.fulfill(jsonResponse([refund]));
        return;
      }
      writes.push(new URL(route.request().url()).pathname);
      await route.fulfill(jsonResponse(refund));
    });
    await page.goto("/backoffice/finance");
    await kiemTraHoiLai(page, writes, ten, noiDung);
    expect(writes[0]).toContain(`/55/${action}`);
  });
}

test("quản trị: khóa hoặc tạm dừng tài khoản phải hỏi lại, mở lại thì không", async ({ page }) => {
  await seedAuthSession(page, {
    roles: ["operations_staff"], permissions: ["backoffice.admin"], mockMyNotifications: true
  });
  const user = {
    id: 9, email: "ops@example.test", displayName: "Điều hành A", phone: "0900000002", status: "active",
    emailVerified: true, avatarUrl: null, lockedAt: null, lastLoginAt: taoThoiDiemTuongLai(-30),
    roles: ["operations_staff"]
  };
  const writes: string[] = [];
  await page.route("**/api/admin/dashboard", (route) =>
    route.fulfill(jsonResponse({ metrics: [], modules: [], auditTrail: [] })));
  await page.route(/\/api\/admin\/users(?:\/.*)?$/, async (route) => {
    if (route.request().method() === "PATCH") {
      user.status = route.request().postDataJSON().status;
      writes.push(user.status);
      await route.fulfill(jsonResponse(user));
      return;
    }
    await route.fulfill(jsonResponse([user]));
  });
  await page.goto("/backoffice/admin");
  const status = page.getByLabel("Trạng thái của tài khoản Điều hành A", { exact: true });
  const tenNut = "Lưu trạng thái cho tài khoản Điều hành A";
  await status.selectOption("locked");
  await kiemTraHoiLai(page, writes, tenNut, /Điều hành A.*Đã khóa/);

  let soLanHoi = 0;
  page.on("dialog", () => { soLanHoi += 1; });
  const save = page.getByRole("button", { name: tenNut });
  await expect(save).toBeEnabled();
  await status.selectOption("active");
  await save.click();
  await expect.poll(() => writes).toEqual(["locked", "active"]);
  expect(soLanHoi).toBe(0);

  await expect(save).toBeEnabled();
  await status.selectOption("suspended");
  await save.click();
  await expect.poll(() => writes).toEqual(["locked", "active", "suspended"]);
  expect(soLanHoi).toBe(1);
});

test("biên tập: lưu trữ hỏi lại và hủy thì không gửi gì", async ({ page }) => {
  const { api, muc } = await moTrangBienTap(page);
  const loiNhac: string[] = [];
  page.on("dialog", (dialog) => {
    loiNhac.push(dialog.message());
    void (loiNhac.length === 1 ? dialog.dismiss() : dialog.accept());
  });
  await muc(0).getByRole("button", { name: "Lưu trữ mềm" }).click();
  expect(loiNhac[0]).toContain("Mục một");
  expect(api.writes).toEqual([]);
  await muc(0).getByRole("button", { name: "Lưu trữ mềm" }).click();
  await expect.poll(() => api.writes.length).toBe(1);
});

test("biên tập: rời trang khi đang sửa thì trình duyệt cảnh báo", async ({ page }) => {
  const { muc } = await moTrangBienTap(page);
  const loai: string[] = [];
  page.on("dialog", (dialog) => { loai.push(dialog.type()); void dialog.accept(); });
  await page.reload();
  await expect(muc(0).getByLabel("Tiêu đề")).toHaveValue("Mục một");
  expect(loai).toEqual([]);
  await muc(0).getByLabel("Tiêu đề").fill("Đang sửa dở");
  await page.reload();
  expect(loai).toEqual(["beforeunload"]);
});
