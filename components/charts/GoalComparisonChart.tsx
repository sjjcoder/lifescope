"use client";

import { useMemo } from "react";
import { buildGoalModel, type GoalTrajectoryPoint } from "@/lib/chartData";
import { goalDatasets } from "@/lib/chartDatasets";
import ChartCanvas, { type LegendItem } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

export type { GoalTrajectoryPoint };

// 線的畫法在 lib/chartDatasets.ts 的 goalDatasets。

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
