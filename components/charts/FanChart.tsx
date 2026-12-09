"use client";

import { useMemo } from "react";
import { buildFanModel, type FanModel, type PercentileData } from "@/lib/chartData";
import type { ChartColors } from "@/lib/chartTheme";
import ChartCanvas, { lineDataset, type LegendItem, type LineDataset } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

export type { PercentileData };

/**
 * 陣列前面的線畫在上面；色帶全部先畫（外圈在下、內圈在上），線畫在色帶上面。
 * - 外圈 P10–P90：用次要色與內圈區分，避免兩層同色只差透明度難以辨認。邊線不加透明度
 *   （半透明的邊線在淺色卡片上只有 2.4:1，scripts/check-contrast.mjs 的圖表線條要 ≥ 3:1）。
 * - 內圈 P25–P75：邊線一側是外圈色帶、一側是兩層色帶，用和中位線同色的 --chart-median，但畫成細點線，和 3px 實線的中位線分得開。
 * - 中位線 P50：用 --chart-median（深色主題比 --accent-primary 亮，在色帶上才看得清楚）。
 * 色帶的顏色與透明度在 globals.css（--chart-band-outer／inner），淺色主題另有一組。
 */
function fanDatasets(model: FanModel, colors: ChartColors): LineDataset[] {
  return [
    lineDataset("一般情況（中位數）", model.p50, colors.median, colors, { width: 3 }),
    // 1 → 2：比一般好一些 ～ 比一般差一些（內圈）
    lineDataset("比一般好一些", model.p75, colors.median, colors, {
      width: 1.5,
      dash: [2, 3],
      fill: { target: 2 },
      background: colors.bandInner,
      hoverPoint: false,
    }),
    lineDataset("比一般差一些", model.p25, colors.median, colors, { width: 1.5, dash: [2, 3], hoverPoint: false }),
    // 3 → 4：運氣好 ～ 運氣差（外圈）
    lineDataset("運氣好（最好一成）", model.p90, colors.secondary, colors, {
      width: 1,
      dash: [4, 3],
      fill: { target: 4 },
      background: colors.bandOuter,
      hoverPoint: false,
    }),
    lineDataset("運氣差（最差一成）", model.p10, colors.secondary, colors, { width: 1, dash: [4, 3], hoverPoint: false }),
  ];
}

const FAN_LEGEND: LegendItem[] = [
  { label: "運氣差～運氣好（中間八成）", line: "secondary", style: "band", band: "bandOuter" },
  { label: "比較常見的範圍（中間一半）", line: "median", style: "band", band: "bandInner" },
  { label: "一般情況（中位數）", line: "median", style: "solid" },
];

export default function FanChart({ data }: { data: PercentileData[] }) {
  // 圖上的線、提示框、「用表格看」都從這一個 model 來（lib/chartData.ts）
  const model = useMemo(() => buildFanModel(data), [data]);
  if (!model) return null;

  return (
    <ChartOrTable table={model.table}>
      <ChartCanvas model={model} datasets={fanDatasets} legend={FAN_LEGEND} heightClass="h-[400px]" />
    </ChartOrTable>
  );
}
