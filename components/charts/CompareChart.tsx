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
import { HousingCompareData, formatTWD } from "@/lib/calculator";
import { formatWanCell } from "@/lib/money";
import ChartOrTable, { ChartTableData, yearRowLabel } from "./ChartOrTable";
import { legendText, legendWrapperStyle, tooltipContentStyle, tooltipItemStyle, tooltipLabelStyle } from "./chartStyles";

/** 表格最後一欄：「租屋多 120 萬」「買房多 35 萬」；相差不到 0.5 萬就寫「差不多」 */
function describeGap(rent: number, buy: number): string {
  const diff = rent - buy;
  if (Math.abs(diff) < 5000) return "差不多";
  return `${diff > 0 ? "租屋" : "買房"}多 ${formatWanCell(Math.abs(diff))}`;
}

export default function CompareChart({ data, loanYears, yearsToCompare }: { data: HousingCompareData[], loanYears?: number, yearsToCompare?: number }) {
  const formattedData = useMemo(() => {
    return data.map((d) => ({
      ...d,
      displayRentNetWorth: Math.round(d.rentNetWorth / 10000), // 轉成萬
      displayBuyNetWorth: Math.round(d.buyNetWorth / 10000), // 轉成萬
    }));
  }, [data]);

  const table = useMemo<ChartTableData>(() => ({
    caption: "租屋和買房：每一年的淨資產",
    rowHeader: "年",
    columns: ["租屋的淨資產", "買房的淨資產", "哪個比較多"],
    rows: data.map((d) => ({
      label: yearRowLabel(d.year),
      cells: [formatWanCell(d.rentNetWorth), formatWanCell(d.buyNetWorth), describeGap(d.rentNetWorth, d.buyNetWorth)],
    })),
  }), [data]);

  if (!data || data.length === 0) return null;

  const last = data[data.length - 1];
  const summary = `租屋或買房的淨資產比較：第 ${last.year} 年租屋 ${formatTWD(last.rentNetWorth)}，買房 ${formatTWD(last.buyNetWorth)}`;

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
                if (key === "displayRentNetWorth") return [formatTWD(Number(value) * 10000), "租屋的淨資產"];
                if (key === "displayBuyNetWorth") return [formatTWD(Number(value) * 10000), "買房的淨資產"];
                return [value, name];
              }}
            />
            {loanYears && yearsToCompare && loanYears <= yearsToCompare && (
              <ReferenceLine
                x={loanYears}
                stroke="var(--text-muted)"
                strokeDasharray="3 3"
                label={{ position: 'insideTopLeft', value: `✨ 第 ${loanYears} 年房貸繳清`, fill: 'var(--text-muted)', fontSize: 14 }}
              />
            )}
            <Legend verticalAlign="bottom" wrapperStyle={legendWrapperStyle} formatter={legendText} />
            <Line
              type="monotone"
              dataKey="displayBuyNetWorth"
              name="買房的淨資產"
              stroke="var(--accent-secondary)"
              strokeWidth={3}
              dot={false}
              activeDot={{ r: 6 }}
            />
            <Line
              type="monotone"
              dataKey="displayRentNetWorth"
              name="租屋的淨資產"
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
