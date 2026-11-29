import { describe, expect, it } from "vitest";

import { capNhatSoTienHopLe, hienThiOSoTien } from "@/components/backoffice-operations-page-client";
import { locThongBaoHoTro } from "@/components/backoffice-support-page-client";
import type { BackofficeNotificationItem } from "@/lib/backoffice-support-api";

describe("o nhap gia goc o backoffice operations", () => {
  it("cho phep xoa het chu so thay vi ep ve gia cu", () => {
    expect(capNhatSoTienHopLe("")).toBe(0);
    expect(hienThiOSoTien(capNhatSoTienHopLe(""))).toBe("");
  });

  it("chi giu chu so va bo so 0 o dau", () => {
    expect(capNhatSoTienHopLe("1.500.000đ")).toBe(1500000);
    expect(capNhatSoTienHopLe("0015")).toBe(15);
    expect(hienThiOSoTien(1200000)).toBe("1200000");
  });
});

describe("loc email ve o backoffice support", () => {
  const taoThongBao = (id: number, bookingCode: string | null, recipientEmail: string, status: string): BackofficeNotificationItem => ({
    id,
    type: "TICKET_ISSUED",
    bookingCode,
    recipientEmail,
    subject: `Vé điện tử ${bookingCode ?? ""}`,
    status,
    retryCount: 0,
    lastError: null,
    createdAt: "2026-11-29T00:00:00Z",
    updatedAt: "2026-11-29T00:00:00Z",
    sentAt: null
  });
  const danhSach = [
    taoThongBao(1, "DF88WP", "a@gmail.com", "SENT"),
    taoThongBao(2, "QX12AB", "b@gmail.com", "FAILED"),
    taoThongBao(3, null, "c@yahoo.com", "PENDING")
  ];

  it("tim theo ma booking khong phan biet hoa thuong", () => {
    expect(locThongBaoHoTro(danhSach, "df88wp", "ALL").map((item) => item.id)).toEqual([1]);
  });

  it("tim theo email va loc trang thai", () => {
    expect(locThongBaoHoTro(danhSach, "gmail", "ALL").map((item) => item.id)).toEqual([1, 2]);
    expect(locThongBaoHoTro(danhSach, "gmail", "FAILED").map((item) => item.id)).toEqual([2]);
    expect(locThongBaoHoTro(danhSach, "  ", "ALL")).toHaveLength(3);
  });
});
