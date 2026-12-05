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
  ReferenceDot,
  Label,
} from "recharts";
import { CustomEvent, YearlyData, formatTWD, isEventActiveInYear } from "@/lib/calculator";
import { formatMoneyReading, formatWanCell } from "@/lib/money";
import ChartOrTable, { ChartTableData, yearRowLabel } from "./ChartOrTable";
import { legendText, legendWrapperStyle, tooltipContentStyle, tooltipItemStyle, tooltipLabelStyle } from "./chartStyles";

/**
 * 表格「這一年的事件」：這一年有發生的事件名稱，加上試算實際計入的合計（YearlyData.eventImpact）。
 * 收入中斷會連續好幾年都算；有保險理賠的年份，試算實際計入 0。
 * 事件金額可能只有幾百元，用到「元」的讀法（formatMoneyReading），不四捨五入成萬。
 */
function describeYearEvents(names: string[], impact: number): string {
  if (names.length === 0 && Math.abs(impact) < 0.5) return "—";
  const label = names.length > 0 ? names.join("、") : "事件";
  const amount = formatMoneyReading(Math.abs(impact)) ?? "—";
  if (amount === "0 元") return `${label}：合計 0 元`;
  return `${label}：${impact > 0 ? "收入" : "支出"} ${amount}`;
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
  const formattedData = useMemo(() => {
    return data.map((d) => ({
      ...d,
      displayAssets: Math.round(d.assets / 10000), // 轉成萬
      displayRealAssets: Math.round(d.realAssets / 10000), // 轉成萬
      displayInvested: Math.round(d.invested / 10000), // 轉成萬
      displayPortfolio: d.portfolioValue ? Math.round(d.portfolioValue / 10000) : Math.round(d.assets / 10000),
      displayLoan: d.loanBalance ? Math.round(d.loanBalance / 10000) : 0,
      eventImpact: d.eventImpact || 0,
    }));
  }, [data]);

  // 同一份數字的表格版（「用表格看」）：金額用原始數字換成「萬」，不是圖上已經四捨五入過的值
  const table = useMemo<ChartTableData>(() => {
    const hasLoan = data.some((d) => (d.loanBalance ?? 0) > 0);
    const hasEvents = events.length > 0;
    const columns = ["帳面淨資產（還沒扣通膨）", "換算成今天的購買力（扣掉通膨）", "累計投入本金"];
    if (hasLoan) columns.push("投資帳戶總市值（含借的錢）", "還沒還完的貸款");
    if (hasEvents) columns.push("這一年的事件（實際計入）");
    return {
      caption: "資產成長曲線：每一年的數字",
      rowHeader: "年",
      columns,
      rows: data.map((d) => {
        const cells = [formatWanCell(d.assets), formatWanCell(d.realAssets), formatWanCell(d.invested)];
        if (hasLoan) cells.push(formatWanCell(d.portfolioValue ?? d.assets), formatWanCell(d.loanBalance ?? 0));
        if (hasEvents) {
          // 和 calculateProjection 用同一個規則判斷哪些事件在這一年發生；金額用試算實際計入的 eventImpact
          const names = events.filter((e) => isEventActiveInYear(e, d.year)).map((e) => e.name || "事件");
          cells.push(describeYearEvents(names, d.eventImpact ?? 0));
        }
        return { label: yearRowLabel(d.year), cells };
      }),
    };
  }, [data, events]);

  if (!data || data.length === 0) return null;

  const last = data[data.length - 1];
  const summary = `資產成長曲線：第 ${last.year} 年帳面淨資產 ${formatTWD(last.assets)}，換算成今天的購買力 ${formatTWD(last.realAssets)}，累計投入本金 ${formatTWD(last.invested)}`;

  return (
    <ChartOrTable table={table}>
      <div className="h-[340px] w-full" role="img" aria-label={summary}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={formattedData}
            margin={{ top: 10, right: 10, left: 20, bottom: 20 }}
          >
            <defs>
              <linearGradient id="colorAssets" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--accent-primary)" stopOpacity={0.3} />
                <stop offset="95%" stopColor="var(--accent-primary)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="colorInvested" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--text-muted)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="var(--text-muted)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="year"
              axisLine={false}
              tickLine={false}
              tickFormatter={(val: number) => `第 ${val} 年`}
              dy={10}
              minTickGap={30}
            />
            <YAxis
              width={75}
              axisLine={false}
              tickLine={false}
              tickFormatter={(val: number) => `${val} 萬`}
              dx={-10}
            />
            <Tooltip
              contentStyle={tooltipContentStyle}
              itemStyle={tooltipItemStyle}
              labelStyle={tooltipLabelStyle}
              labelFormatter={(label) => {
                const yearEvents = events.filter(e => e.year === label);
                if (yearEvents.length > 0) {
                  const eventText = yearEvents.map(e => `${e.name} (${e.amount >= 0 ? '+' : ''}${formatTWD(e.amount)})`).join(", ");
                  return `第 ${label} 年 — 🌟 ${eventText}`;
                }
                return `第 ${label} 年`;
              }}
              // Recharts 3 的第二個參數是 <Line name> 的顯示名稱，不是 dataKey；要用第三個參數 item.dataKey 判斷，
              // 否則永遠落到最後的 fallback，提示框只會顯示沒有單位的「萬」數字。
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              formatter={(value: any, name: any, item: any) => {
                const key = item?.dataKey;
                if (key === "displayAssets") return [formatTWD(Number(value) * 10000), "帳面淨資產（還沒扣通膨）"];
                if (key === "displayPortfolio") return [formatTWD(Number(value) * 10000), "投資帳戶總市值（含借的錢）"];
                if (key === "displayRealAssets") return [formatTWD(Number(value) * 10000), "換算成今天的購買力（扣掉通膨）"];
                if (key === "displayInvested") return [formatTWD(Number(value) * 10000), "累計投入本金"];
                if (key === "displayLoan") return [formatTWD(Number(value) * 10000), "還沒還完的貸款"];
                if (key === "eventImpact") return [formatTWD(Number(value)), "🌟 這一年的事件"];
                return [value, name];
              }}
            />
            <Legend verticalAlign="bottom" wrapperStyle={legendWrapperStyle} formatter={legendText} />
            {formattedData.some((d) => d.displayLoan > 0) && (
              <Line
                type="monotone"
                dataKey="displayPortfolio"
                name="投資帳戶總市值"
                stroke="var(--accent-secondary)"
                strokeWidth={3}
                dot={false}
              />
            )}
            <Line
              type="monotone"
              dataKey="displayRealAssets"
              name="換算成今天的購買力"
              stroke="var(--chart-amber)"
              strokeWidth={3}
              strokeDasharray={formattedData.some((d) => d.displayLoan > 0) ? "5 5" : undefined}
              dot={false}
            />
            <Area
              type="monotone"
              dataKey="displayInvested"
              name="投入本金"
              // 這條線會被上面「帳面淨資產」的青綠漸層蓋過去；--text-muted 在漸層上不到 3:1，用 --text-secondary
              stroke="var(--text-secondary)"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#colorInvested)"
            />
            <Area
              type="monotone"
              dataKey="displayAssets"
              name="帳面淨資產"
              stroke="var(--accent-primary)"
              strokeWidth={3}
              fillOpacity={1}
              fill="url(#colorAssets)"
            />
            {events.map((ev, i) => {
              const dataPoint = formattedData.find((d) => d.year === ev.year);
              if (!dataPoint) return null;
              return (
                <ReferenceDot
                  key={i}
                  x={ev.year}
                  y={dataPoint.displayRealAssets}
                  r={7}
                  // 看得到的圓點 14px，但外面包一圈透明的 44px 圓，手指點得到（易讀標準：可點的東西 ≥ 44px）
                  shape={(dot) => (
                    <g style={{ cursor: "pointer" }} onClick={() => onEventClick?.(ev.year, i)}>
                      <circle cx={dot.cx} cy={dot.cy} r={22} fill="transparent" />
                      <circle cx={dot.cx} cy={dot.cy} r={7} fill="var(--bg-primary)" stroke="var(--accent-primary)" strokeWidth={2} />
                    </g>
                  )}
                >
                  <Label value={`🌟 ${ev.name}`} position="top" fill="var(--text-primary)" fontSize={14} offset={10} />
                </ReferenceDot>
              );
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </ChartOrTable>
  );
}
