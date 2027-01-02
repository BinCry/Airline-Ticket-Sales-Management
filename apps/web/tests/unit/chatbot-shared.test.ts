import { describe, expect, it } from "vitest";

import { redactBookingCodes } from "@/lib/chatbot-shared";

describe("redactBookingCodes", () => {
  it("che mã đặt chỗ nhưng giữ mã chuyến và chữ thường", () => {
    expect(redactBookingCodes("Đơn MRV5JD bay VN5201 đi biển 3N2Đ")).toBe(
      "Đơn [mã đặt chỗ] bay VN5201 đi biển 3N2Đ"
    );
    expect(redactBookingCodes("a6c2p1, chuyến AT02270103 ngày 050127")).toBe(
      "[mã đặt chỗ], chuyến AT02270103 ngày 050127"
    );
  });

  it("che cả mã đặt chỗ chỉ có chữ", () => {
    expect(redactBookingCodes("Xem giúp mình MRVQJD")).toBe("Xem giúp mình [mã đặt chỗ]");
    expect(redactBookingCodes("CHUYEN DANANG PLEIKU")).toBe("CHUYEN DANANG PLEIKU");
  });
});
