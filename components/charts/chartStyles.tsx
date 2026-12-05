import type { CSSProperties, ReactNode } from "react";

// 四張圖共用的提示框與圖例樣式。顏色全部用 app/globals.css 的變數，淺色、深色主題自動跟著換
// （scripts/check-contrast.mjs 量過這些組合：提示框上的字、卡片上的圖例字都 ≥ 4.5:1）。

export const tooltipContentStyle: CSSProperties = {
  backgroundColor: "var(--bg-tooltip)",
  backdropFilter: "blur(8px)",
  border: "1px solid var(--border-subtle)",
  borderRadius: "12px",
  boxShadow: "var(--shadow-card)",
  color: "var(--text-primary)",
};

/** 提示框裡每一項的字：統一用主要文字色。不用線條本身的顏色，淺色主題的淡色線條當成字會太淡。 */
export const tooltipItemStyle: CSSProperties = { color: "var(--text-primary)" };
export const tooltipLabelStyle: CSSProperties = { color: "var(--text-primary)", fontWeight: 600 };

export const legendWrapperStyle: CSSProperties = { fontSize: 15, lineHeight: 1.6, paddingTop: 8 };

/** 圖例文字：Recharts 預設把字塗成線條的顏色；改成次要文字色，線條顏色留給前面的小色塊。 */
export function legendText(value: ReactNode): ReactNode {
  return <span style={{ color: "var(--text-secondary)" }}>{value}</span>;
}
