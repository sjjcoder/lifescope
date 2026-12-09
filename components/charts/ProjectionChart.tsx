"use client";

import { useMemo } from "react";
import type { CustomEvent, YearlyData } from "@/lib/calculator";
import { buildProjectionModel, type ProjectionModel } from "@/lib/chartData";
import { CHART_AREA_ALPHA, type ChartColors } from "@/lib/chartTheme";
import ChartCanvas, { lineDataset, verticalGradient, type LegendItem, type LineDataset } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

/**
 * 線的畫法（模組層級的函式，ChartCanvas 用它判斷要不要重畫）。陣列前面的線畫在上面：
 * 帳面淨資產（青綠，面積）在最上層，投入本金的面積在它下面；兩塊面積都先畫，所有線都畫在面積上面。
 * 「投資帳戶總市值」那條線與「換算成今天的購買力」畫成虛線，看的是 model.hasLoan——和表格的兩欄同一個值。
 */
function projectionDatasets(model: ProjectionModel, colors: ChartColors): LineDataset[] {
  const sets: LineDataset[] = [
    lineDataset("帳面淨資產", model.assets, colors.primary, colors, {
      width: 3,
      fill: { target: "origin" },
      background: verticalGradient(colors.primary, CHART_AREA_ALPHA.assets, "primary"),
    }),
    // 這條線會被上面「帳面淨資產」的青綠漸層蓋過去；--text-muted 在漸層上不到 3:1，用 --text-secondary
    lineDataset("投入本金", model.invested, colors.invested, colors, {
      width: 2,
      fill: { target: "origin" },
      background: verticalGradient(colors.invested, CHART_AREA_ALPHA.invested, "invested"),
    }),
    lineDataset("換算成今天的購買力", model.realAssets, colors.amber, colors, { width: 3, dash: model.hasLoan ? [5, 5] : [] }),
  ];
  if (model.portfolio) sets.push(lineDataset("投資帳戶總市值", model.portfolio, colors.secondary, colors, { width: 3 }));
  return sets;
}

// 頁面在沒有開人生事件時每次都傳一個新的 []；換成同一個空陣列，model 才不會每次 render 都重算、圖也不會白白重畫
const NO_EVENTS: CustomEvent[] = [];

function projectionLegend(model: ProjectionModel): LegendItem[] {
  const items: LegendItem[] = [];
  if (model.hasLoan) items.push({ label: "投資帳戶總市值", line: "secondary", style: "solid" });
  items.push(
    { label: "換算成今天的購買力", line: "amber", style: model.hasLoan ? "dashed" : "solid" },
    { label: "投入本金", line: "invested", style: "solid" },
    { label: "帳面淨資產", line: "primary", style: "solid" },
  );
  return items;
}

export default function ProjectionChart({
  data,
  events = [],
  onEventClick,
}: {
  data: YearlyData[];
  events?: CustomEvent[];
  onEventClick?: (year: number, index: number) => void;
}) {
  // 圖上的線、提示框、「用表格看」都從這一個 model 來（lib/chartData.ts）
  const eventList = events.length === 0 ? NO_EVENTS : events;
  const model = useMemo(() => buildProjectionModel(data, eventList), [data, eventList]);
  const legend = useMemo(() => (model ? projectionLegend(model) : []), [model]);

  if (!model) return null;

  return (
    <ChartOrTable table={model.table}>
      <ChartCanvas
        model={model}
        datasets={projectionDatasets}
        legend={legend}
        heightClass="h-[340px]"
        markers={model.markers}
        onMarkerClick={(marker) => onEventClick?.(marker.year, marker.index)}
        extraHint={model.markers.length > 0 ? "點一下圖上的 🌟，會跳到那個事件的設定。" : undefined}
      />
    </ChartOrTable>
  );
}
