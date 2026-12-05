"use client";

import { useMemo } from "react";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
} from "recharts";
import { formatTWD } from "@/lib/calculator";
import { formatWanCell } from "@/lib/money";
import ChartOrTable, { ChartTableData, yearRowLabel } from "./ChartOrTable";
import { legendText, legendWrapperStyle, tooltipContentStyle, tooltipItemStyle, tooltipLabelStyle } from "./chartStyles";

export interface PercentileData {
  year: number;
  p90: number;
  p75: number;
  p50: number;
  p25: number;
  p10: number;
}

export default function FanChart({ data }: { data: PercentileData[] }) {
  const formattedData = useMemo(() => {
    return data.map((d) => ({
      year: d.year,
      // For standard Recharts ranging areas, we send arrays [min, max]
      range90_10: [Math.round(d.p10 / 10000), Math.round(d.p90 / 10000)],
      range75_25: [Math.round(d.p25 / 10000), Math.round(d.p75 / 10000)],
      median: Math.round(d.p50 / 10000),
      original: d
    }));
  }, [data]);

  // 「用表格看」：同一份百分位數字，由差到好排成五欄
  const table = useMemo<ChartTableData>(() => ({
    caption: "1,000 種未來：每一年的資產，由運氣差排到運氣好",
    rowHeader: "年",
    columns: ["運氣差（最差一成）", "比一般差一些", "一般情況（中位數）", "比一般好一些", "運氣好（最好一成）"],
    rows: data.map((d) => ({
      label: yearRowLabel(d.year),
      cells: [d.p10, d.p25, d.p50, d.p75, d.p90].map(formatWanCell),
    })),
  }), [data]);

  if (!data || data.length === 0) return null;

  const last = data[data.length - 1];
  const summary = `1,000 種未來的資產走勢圖：第 ${last.year} 年，一般情況 ${formatTWD(last.p50)}，運氣差（最差一成）${formatTWD(last.p10)}，運氣好（最好一成）${formatTWD(last.p90)}`;

  return (
    <ChartOrTable table={table}>
      <div className="h-[400px] w-full" role="img" aria-label={summary}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={formattedData}
            margin={{ top: 10, right: 10, left: 20, bottom: 15 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
            <XAxis
              dataKey="year"
              axisLine={false}
              tickLine={false}
              tickFormatter={(val) => `第 ${val} 年`}
              dy={10}
              minTickGap={30}
            />
            <YAxis
              width={80}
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
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              formatter={(value: any, name: any, props: any) => {
                const key = props?.dataKey;
                if (key === "median") return [formatTWD(Number(value) * 10000), name];
                if (key === "range75_25" || key === "range90_10") return [`${formatTWD(value[0] * 10000)} ~ ${formatTWD(value[1] * 10000)}`, name];
                return [value, name];
              }}
            />

            {/* 標籤放在線的上方（insideBottomLeft），不會和下方 X 軸的「第 N 年」擠在一起 */}
            {/* 線色用 --chart-zero：這條線可能穿過色帶，--accent-danger 在色帶上看不清楚 */}
            <ReferenceLine y={0} stroke="var(--chart-zero)" strokeWidth={2} strokeDasharray="5 5" label={{ position: 'insideBottomLeft', value: '0 元：錢用完', fill: 'var(--text-danger)', fontSize: 14 }} />

            {/* Outer Fan P10-P90：用次要色與內圈區分，避免兩層同色只差透明度難以辨認。
                色帶的顏色與透明度在 globals.css（--chart-band-outer／inner），淺色主題另有一組。
                邊線不加透明度：半透明的邊線在淺色卡片上只有 2.4:1（scripts/check-contrast.mjs 的圖表線條要 ≥ 3:1）。 */}
            <Area
              type="monotone"
              dataKey="range90_10"
              name="運氣差～運氣好（中間八成）"
              stroke="var(--accent-secondary)"
              strokeWidth={1}
              strokeDasharray="4 3"
              fill="var(--chart-band-outer)"
              fillOpacity={1}
            />

            {/* Inner Fan P25-P75：邊線一側是外圈色帶、一側是兩層色帶，用和中位線同色的 --chart-median，
                但畫成細虛線，和 3px 實線的中位線分得開 */}
            <Area
              type="monotone"
              dataKey="range75_25"
              name="比較常見的範圍（中間一半）"
              stroke="var(--chart-median)"
              strokeWidth={1.5}
              strokeDasharray="2 3"
              fill="var(--chart-band-inner)"
              fillOpacity={1}
            />

            {/* Median Line P50：畫在兩層色帶上面，用 --chart-median（深色主題比 --accent-primary 亮，在色帶上才看得清楚） */}
            <Line
              type="monotone"
              dataKey="median"
              name="一般情況（中位數）"
              stroke="var(--chart-median)"
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 6 }}
            />
            <Legend verticalAlign="bottom" wrapperStyle={legendWrapperStyle} formatter={legendText} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </ChartOrTable>
  );
}
