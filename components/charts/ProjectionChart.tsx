"use client";

import { useMemo } from "react";
import type { CustomEvent, YearlyData } from "@/lib/calculator";
import { buildProjectionModel, type ProjectionModel } from "@/lib/chartData";
import { projectionDatasets } from "@/lib/chartDatasets";
import ChartCanvas, { type LegendItem } from "./ChartCanvas";
import ChartOrTable from "./ChartOrTable";

// 線的畫法（哪條線在上面、什麼時候畫成虛線）在 lib/chartDatasets.ts 的 projectionDatasets，tests/charts.test.ts 測得到。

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
