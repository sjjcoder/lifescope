"use client";

import { useMemo } from "react";
import type { HousingCompareData } from "@/lib/calculator";
import { buildCompareModel, type CompareModel } from "@/lib/chartData";
import type { ChartColors } from "@/lib/chartTheme";
import ChartCanvas, { lineDataset, type LegendItem, type LineDataset } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

/** 陣列前面的線畫在上面：租屋（青綠）在買房（藍）上面，和 Recharts 版相同 */
function compareDatasets(model: CompareModel, colors: ChartColors): LineDataset[] {
  return [
    lineDataset("租屋的淨資產", model.rent, colors.primary, colors, { width: 3 }),
    lineDataset("買房的淨資產", model.buy, colors.secondary, colors, { width: 3 }),
  ];
}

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
