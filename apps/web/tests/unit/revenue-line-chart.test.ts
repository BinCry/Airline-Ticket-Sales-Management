import { describe, expect, it } from "vitest";

import {
  buildRevenueLineChart,
  LINE_CHART_HEIGHT,
  LINE_CHART_PADDING
} from "@/lib/revenue-line-chart";

const DAY_BIEU_DO = LINE_CHART_HEIGHT - LINE_CHART_PADDING;
const DINH_BIEU_DO = LINE_CHART_PADDING;

function taoBieuDo(...doanhThu: number[]) {
  return buildRevenueLineChart(doanhThu.map((netRevenue) => ({ netRevenue })));
}

describe("buildRevenueLineChart", () => {
  it("đặt đường ở đáy khi cả kỳ không có doanh thu", () => {
    const bieuDo = taoBieuDo(0, 0, 0);

    expect(bieuDo.points.map((diem) => diem.y)).toEqual([DAY_BIEU_DO, DAY_BIEU_DO, DAY_BIEU_DO]);
    expect(bieuDo.zeroY).toBe(DAY_BIEU_DO);
  });

  it("đặt ngày cao nhất ở đỉnh và ngày bằng 0 ở đáy", () => {
    expect(taoBieuDo(0, 5000).points.map((diem) => diem.y)).toEqual([DAY_BIEU_DO, DINH_BIEU_DO]);
  });

  it("đặt mốc 0 ở đỉnh khi kỳ chỉ có hoàn tiền", () => {
    const bieuDo = taoBieuDo(0, -5000);

    expect(bieuDo.zeroY).toBe(DINH_BIEU_DO);
    expect(bieuDo.points.map((diem) => diem.y)).toEqual([DINH_BIEU_DO, DAY_BIEU_DO]);
  });
});
