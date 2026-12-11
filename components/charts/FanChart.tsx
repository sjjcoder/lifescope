"use client";

import { useMemo } from "react";
import { buildFanModel, type PercentileData } from "@/lib/chartData";
import { fanDatasets } from "@/lib/chartDatasets";
import ChartCanvas, { type LegendItem } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

export type { PercentileData };

// 線與色帶的畫法（每條色帶填到哪條線）在 lib/chartDatasets.ts 的 fanDatasets，tests/charts.test.ts 鎖住色帶的填色目標。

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
