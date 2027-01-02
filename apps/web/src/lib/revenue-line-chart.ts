export const LINE_CHART_WIDTH = 960;
export const LINE_CHART_HEIGHT = 320;
export const LINE_CHART_PADDING = 36;

function buildLinePath(points: Array<{ x: number; y: number }>) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
}

export function buildRevenueLineChart<T extends { netRevenue: number }>(buckets: T[]) {
  const values = buckets.map((bucket) => bucket.netRevenue);
  const minValue = Math.min(...values, 0);
  // Khi cả kỳ bằng 0, lấy mốc trên là 1 để đường nằm ở đáy thay vì sát mép trên.
  const maxValue = Math.max(...values, minValue === 0 ? 1 : 0);
  const valueRange = maxValue - minValue;
  const plotWidth = LINE_CHART_WIDTH - LINE_CHART_PADDING * 2;
  const plotHeight = LINE_CHART_HEIGHT - LINE_CHART_PADDING * 2;
  const points = buckets.map((bucket, index) => {
    const x = LINE_CHART_PADDING + (
      buckets.length <= 1
        ? plotWidth / 2
        : (index / (buckets.length - 1)) * plotWidth
    );
    const y = LINE_CHART_PADDING + ((maxValue - bucket.netRevenue) / valueRange) * plotHeight;

    return {
      bucket,
      x: Math.round(x),
      y: Math.round(y)
    };
  });
  const linePath = buildLinePath(points);
  const areaPath = points.length > 0
    ? `${linePath} L ${points[points.length - 1].x} ${LINE_CHART_HEIGHT - LINE_CHART_PADDING} L ${points[0].x} ${LINE_CHART_HEIGHT - LINE_CHART_PADDING} Z`
    : "";
  const zeroY = Math.round(LINE_CHART_PADDING + (maxValue / valueRange) * plotHeight);

  return {
    areaPath,
    linePath,
    points,
    zeroY
  };
}
