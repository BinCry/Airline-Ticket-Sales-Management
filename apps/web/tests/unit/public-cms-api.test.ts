import { describe, expect, it } from "vitest";

import { locMucTiengViet } from "@/lib/public-cms-api";

describe("locMucTiengViet", () => {
  it("chỉ giữ mục tiếng Việt có tiêu đề", () => {
    expect(locMucTiengViet([
      { title: "Mở bán", locale: "vi" },
      { title: "On sale", locale: "en" },
      { locale: "vi" },
      null
    ])).toEqual([{ title: "Mở bán", locale: "vi" }]);
  });

  it("trả về danh sách rỗng khi dữ liệu sai dạng", () => {
    expect(locMucTiengViet(undefined)).toEqual([]);
  });
});
