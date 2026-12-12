"use client";

import { useMemo } from "react";
import type { HousingCompareData } from "@/lib/calculator";
import { buildCompareModel } from "@/lib/chartData";
import { compareDatasets } from "@/lib/chartDatasets";
import ChartCanvas, { type LegendItem } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

// 線的畫法在 lib/chartDatasets.ts 的 compareDatasets。

const COMPARE_LEGEND: LegendItem[] = [
  { label: "買房的淨資產", line: "secondary", style: "solid" },
  { label: "租屋的淨資產", line: "primary", style: "solid" },
];

export default function CompareChart({ data, loanYears, yearsToCompare }: { data: HousingCompareData[]; loanYears?: number; yearsToCompare?: number }) {
  // 圖上的線、「第 N 年房貸繳清」參考線、提示框、「用表格看」都從這一個 model 來（lib/chartData.ts）
  const model = useMemo(() => buildCompareModel(data, loanYears, yearsToCompare), [data, loanYears, yearsToCompare]);
  if (!model) return null;

  return (
    <ChartOrTable table={model.table}>
      <ChartCanvas model={model} datasets={compareDatasets} legend={COMPARE_LEGEND} heightClass="h-[340px]" />
    </ChartOrTable>
  );
}
