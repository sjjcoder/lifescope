"use client";

import { useMemo } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from "recharts";
import { formatTWD } from "@/lib/calculator";
import { formatWanCell } from "@/lib/money";
import ChartOrTable, { ChartTableData, yearRowLabel } from "./ChartOrTable";
import { legendText, legendWrapperStyle, tooltipContentStyle, tooltipItemStyle, tooltipLabelStyle } from "./chartStyles";

export interface GoalTrajectoryPoint {
  year: number;
  current: number;
  required: number;
}

export default function GoalComparisonChart({
  data,
  targetAssets,
}: {
  data: GoalTrajectoryPoint[];
  targetAssets: number;
}) {
  const formattedData = useMemo(() => {
    return data.map((d) => ({
      ...d,
      displayCurrent: Math.round(d.current / 10000), // 轉成萬
      displayRequired: Math.round(d.required / 10000), // 轉成萬
    }));
  }, [data]);

  const table = useMemo<ChartTableData>(() => ({
    caption: `照目前步調和要達成目標的步調：每一年的資產（目標 ${formatWanCell(targetAssets)}）`,
    rowHeader: "年",
    columns: ["照目前步調", "要達成目標的步調"],
    rows: data.map((d) => ({
      label: yearRowLabel(d.year),
      cells: [formatWanCell(d.current), formatWanCell(d.required)],
    })),
  }), [data, targetAssets]);

  const displayTarget = Math.round(targetAssets / 10000);

  if (!data || data.length === 0) return null;

  const last = data[data.length - 1];
  const summary = `目標回推對比：第 ${last.year} 年照目前步調可達 ${formatTWD(last.current)}，照要達成目標的步調為 ${formatTWD(last.required)}，目標 ${formatTWD(targetAssets)}`;

  return (
    <ChartOrTable table={table}>
      <div className="h-[340px] w-full" role="img" aria-label={summary}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={formattedData}
            margin={{ top: 10, right: 10, left: 20, bottom: 20 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="year"
              axisLine={false}
              tickLine={false}
              tickFormatter={(val) => `第 ${val} 年`}
              dy={10}
            />
            <YAxis
              width={75}
              axisLine={false}
              tickLine={false}
              tickFormatter={(val) => `${val} 萬`}
              dx={-10}
            />
            <Tooltip
              contentStyle={tooltipContentStyle}
              itemStyle={tooltipItemStyle}
              labelStyle={tooltipLabelStyle}
              labelFormatter={(label) => `第 ${label} 年`}
              // 第二個參數是顯示名稱，要用第三個參數 item.dataKey 判斷（見 ProjectionChart 的說明）
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              formatter={(value: any, name: any, item: any) => {
                const key = item?.dataKey;
                if (key === "displayCurrent") return [formatTWD(Number(value) * 10000), "照目前步調"];
                if (key === "displayRequired") return [formatTWD(Number(value) * 10000), "要達成目標的步調"];
                return [value, name];
              }}
            />
            <ReferenceLine
              y={displayTarget}
              stroke="var(--accent-secondary)"
              strokeDasharray="3 3"
              label={{ position: "insideTopLeft", value: `🎯 目標 ${displayTarget} 萬`, fill: "var(--accent-secondary)", fontSize: 14 }}
            />
            <Legend verticalAlign="bottom" wrapperStyle={legendWrapperStyle} formatter={legendText} />
            <Line
              type="monotone"
              dataKey="displayCurrent"
              name="照目前步調"
              stroke="var(--text-muted)"
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 6 }}
            />
            <Line
              type="monotone"
              dataKey="displayRequired"
              name="要達成目標的步調"
              stroke="var(--accent-primary)"
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartOrTable>
  );
}
