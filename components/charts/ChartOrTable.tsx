"use client";

import { useId, useState } from "react";
import ChoiceButtons from "@/components/ChoiceButtons";
import type { ChartTableData } from "@/lib/chartData";

// 表格的資料型別與列名都在 lib/chartData.ts：圖、提示框、表格用同一個 model 算，不在這裡另外算。
export type { ChartTableData } from "@/lib/chartData";

const VIEW_OPTIONS = [
  { value: "chart", label: "用圖看" },
  { value: "table", label: "用表格看" },
] as const;
type View = (typeof VIEW_OPTIONS)[number]["value"];

/**
 * 圖表上方加一組「用圖看／用表格看」：看不清楚圖、或用螢幕閱讀器的人，可以改看同一份數字的表格。
 * 表格有標題（caption）、欄名與列名（th scope），金額以「萬」為單位；很長時在框裡上下捲動，欄名固定在上面。
 */
export default function ChartOrTable({ table, children }: { table: ChartTableData; children: React.ReactNode }) {
  const [view, setView] = useState<View>("chart");
  const captionId = useId();

  return (
    <div>
      <ChoiceButtons options={VIEW_OPTIONS} value={view} onChange={setView} ariaLabel="顯示方式" className="justify-end mb-3 no-print" />
      {view === "chart" ? (
        children
      ) : (
        // 可以捲動的區塊要能用鍵盤捲（tabIndex），並且有名稱（aria-labelledby 指到表格標題）
        <div
          role="region"
          aria-labelledby={captionId}
          tabIndex={0}
          className="chart-table-scroll max-h-[420px] overflow-auto rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <table className="chart-table w-full text-sm">
            <caption id={captionId} className="text-left px-3 py-2 font-semibold" style={{ color: "var(--text-primary)" }}>
              {table.caption}
            </caption>
            <thead>
              <tr>
                <th scope="col">{table.rowHeader}</th>
                {table.columns.map((column) => (
                  <th key={column} scope="col">{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {row.cells.map((cell, i) => (
                    <td key={table.columns[i]}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
