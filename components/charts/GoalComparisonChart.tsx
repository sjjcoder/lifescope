"use client";

import { useMemo } from "react";
import { buildGoalModel, type GoalModel, type GoalTrajectoryPoint } from "@/lib/chartData";
import type { ChartColors } from "@/lib/chartTheme";
import ChartCanvas, { lineDataset, type LegendItem, type LineDataset } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

export type { GoalTrajectoryPoint };

/** 陣列前面的線畫在上面：要達成目標的步調（青綠）在照目前步調（灰）上面，和 Recharts 版相同 */
function goalDatasets(model: GoalModel, colors: ChartColors): LineDataset[] {
  return [
    lineDataset("要達成目標的步調", model.required, colors.primary, colors, { width: 3 }),
    lineDataset("照目前步調", model.current, colors.muted, colors, { width: 3 }),
  ];
}

const GOAL_LEGEND: LegendItem[] = [
  { label: "照目前步調", line: "muted", style: "solid" },
  { label: "要達成目標的步調", line: "primary", style: "solid" },
];

export default function GoalComparisonChart({ data, targetAssets }: { data: GoalTrajectoryPoint[]; targetAssets: number }) {
  // 圖上的線、目標參考線、提示框、「用表格看」都從這一個 model 來（lib/chartData.ts）
  const model = useMemo(() => buildGoalModel(data, targetAssets), [data, targetAssets]);
  if (!model) return null;

  return (
    <ChartOrTable table={model.table}>
      <ChartCanvas model={model} datasets={goalDatasets} legend={GOAL_LEGEND} heightClass="h-[340px]" />
    </ChartOrTable>
  );
}
