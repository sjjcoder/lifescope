"use client";

import { useId, useState } from "react";
import ChoiceButtons from "@/components/ChoiceButtons";

/** 圖表的同一份數字，改用表格呈現（每一列是一年） */
export interface ChartTableData {
  /** 表格標題：說清楚這是哪張圖的數字 */
  caption: string;
  /** 第一欄（每一列的標題）的欄名，例如「年」 */
  rowHeader: string;
  /** 其他欄的欄名 */
  columns: string[];
  rows: { label: string; cells: string[] }[];
}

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

/** 列名：第 0 年就是現在 */
export function yearRowLabel(year: number): string {
  return year === 0 ? "現在（第 0 年）" : `第 ${year} 年`;
}
