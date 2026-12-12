// 圖表的顏色與字型：Chart.js 畫在 canvas 上，不會自己吃 CSS 變數。
// 建立／更新圖表時用 getComputedStyle 讀出目前主題的值；主題一換就重讀、重畫（subscribeChartTheme）。
//
// 每一個顏色都對應 app/globals.css 的一個變數，並標明它在圖上是什麼：
// - text：畫在 canvas 上的字（座標軸刻度、參考線標籤）→ 變數必須在 scripts/check-contrast.mjs 的 TEXT_TOKENS
//   （每一種常見底色都量過 ≥ 4.5:1）。
// - line：線條、參考線與格線 → 必須在 GRAPHIC_PAIRS 量過 ≥ 3:1。
// - fill：色帶、面積、字外圍的描邊底色 → 在 check-contrast 當底色層量。
// tests/contrast.test.ts 檢查上面三項；tests/chartTheme.test.ts 檢查讀不到變數時的退回值。
// 曾經的問題（Recharts 版）：圖表文字的顏色散在各個元件的 fill 屬性和 globals.css 的 .recharts-* 規則裡，
// 格線用 --border-subtle（不到 1.3:1）也沒人量過。現在 canvas 上的每一個顏色都要經過這裡。
//
// 只用可抹除的 TypeScript 語法，匯入路徑帶 .ts（Node 測試直接執行）。

import { subscribeThemeChoice } from "./theme.ts";

export type ChartColorKind = "text" | "line" | "fill";

export interface ChartColorSpec {
  cssVar: string;
  kind: ChartColorKind;
  /** 讀不到變數時用的值：深色主題（:root 預設）的值，tests/chartTheme.test.ts 會和 globals.css 比對 */
  fallback: string;
}

export type ChartColorKey =
  | "axisText"
  | "dangerText"
  | "mutedText"
  | "targetText"
  | "grid"
  | "primary"
  | "secondary"
  | "amber"
  | "invested"
  | "muted"
  | "median"
  | "zero"
  | "bandOuter"
  | "bandInner"
  | "labelHalo";

export const CHART_COLORS: Readonly<Record<ChartColorKey, ChartColorSpec>> = {
  // 字
  axisText: { cssVar: "--text-muted", kind: "text", fallback: "#8695AB" },
  dangerText: { cssVar: "--text-danger", kind: "text", fallback: "#F87171" },
  mutedText: { cssVar: "--text-muted", kind: "text", fallback: "#8695AB" },
  targetText: { cssVar: "--accent-secondary", kind: "text", fallback: "#60A5FA" },
  // 線
  grid: { cssVar: "--chart-grid", kind: "line", fallback: "#64748B" },
  primary: { cssVar: "--accent-primary", kind: "line", fallback: "#00D4AA" },
  secondary: { cssVar: "--accent-secondary", kind: "line", fallback: "#60A5FA" },
  amber: { cssVar: "--chart-amber", kind: "line", fallback: "#F59E0B" },
  invested: { cssVar: "--text-secondary", kind: "line", fallback: "#94A3B8" },
  muted: { cssVar: "--text-muted", kind: "line", fallback: "#8695AB" },
  median: { cssVar: "--chart-median", kind: "line", fallback: "#99F6E4" },
  zero: { cssVar: "--chart-zero", kind: "line", fallback: "#FECACA" },
  // 面積與底色
  bandOuter: { cssVar: "--chart-band-outer", kind: "fill", fallback: "rgba(96, 165, 250, 0.18)" },
  bandInner: { cssVar: "--chart-band-inner", kind: "fill", fallback: "rgba(0, 212, 170, 0.42)" },
  labelHalo: { cssVar: "--bg-card", kind: "fill", fallback: "#1a2332" },
};

export type ChartColors = Record<ChartColorKey, string>;

/**
 * 資產成長曲線兩塊漸層面積最濃處的透明度（由上往下淡到 0）。scripts/check-contrast.mjs 直接匯入這兩個值，
 * 量「線條畫在兩層漸層上」的對比。曾經是 0.3 與 0.2：兩層疊在一起時，深色主題的「投入本金」線只剩 2.5:1。
 */
export const CHART_AREA_ALPHA = { assets: 0.25, invested: 0.1 } as const;

/** 讀一個 CSS 變數的值；讀不到時回傳空字串 */
export type CssVarReader = (cssVar: string) => string;

/** 用 read 讀出每一個顏色；讀不到、讀到空白或讀的時候出錯，就用退回值。read 是 null（伺服器端、測試）時全部用退回值。 */
export function resolveChartColors(read: CssVarReader | null): ChartColors {
  const out = {} as ChartColors;
  for (const key of Object.keys(CHART_COLORS) as ChartColorKey[]) {
    const spec = CHART_COLORS[key];
    let value = "";
    if (read) {
      try {
        value = String(read(spec.cssVar) ?? "").trim();
      } catch {
        value = "";
      }
    }
    out[key] = value !== "" ? value : spec.fallback;
  }
  return out;
}

/** 瀏覽器裡讀目前主題的顏色（<html> 上的 CSS 變數）。沒有 document（伺服器端）時全部用退回值。 */
export function readChartColors(): ChartColors {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return resolveChartColors(null);
  try {
    const style = getComputedStyle(document.documentElement);
    return resolveChartColors((name) => style.getPropertyValue(name));
  } catch {
    return resolveChartColors(null);
  }
}

/**
 * canvas 上的字級（CSS px）：易讀標準「任何文字（含圖表軸）≥ 14px」，tests/chartTheme.test.ts 檢查。
 * 提示框、圖例、操作說明是 HTML，字級寫在 globals.css 的 .chart-*（≥ 15px）。
 */
export const CHART_FONT_SIZE = { axis: 14, label: 14 } as const;

export const CHART_FONT_FALLBACK ='"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';

/** canvas 上的字用和頁面一樣的字型（body 的 Inter＋繁中字型堆疊） */
export function readChartFontFamily(element: Element | null): string {
  if (!element || typeof getComputedStyle !== "function") return CHART_FONT_FALLBACK;
  try {
    const family = getComputedStyle(element).fontFamily.trim();
    return family !== "" ? family : CHART_FONT_FALLBACK;
  } catch {
    return CHART_FONT_FALLBACK;
  }
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** "#RGB"、"#RRGGBB"、"#RRGGBBAA"、"rgb(…)"、"rgba(…)"（逗號或空白分隔）；看不懂回傳 null */
export function parseCssColor(text: string): Rgba | null {
  const s = text.trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) {
    const [r, g, b] = m[1].split("").map((c) => parseInt(c + c, 16));
    return { r, g, b, a: 1 };
  }
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: m[2] ? parseInt(m[2], 16) / 255 : 1,
    };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i);
  if (m) {
    const alpha = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    const parts = [Number(m[1]), Number(m[2]), Number(m[3]), alpha];
    if (parts.some((n) => !Number.isFinite(n))) return null;
    return { r: parts[0], g: parts[1], b: parts[2], a: Math.min(1, Math.max(0, parts[3])) };
  }
  return null;
}

/** 同一個顏色乘上透明度（漸層面積用）；看不懂的顏色改用 fallback，兩個都看不懂就是透明 */
export function withAlpha(color: string, alpha: number, fallback: string): string {
  const c = parseCssColor(color) ?? parseCssColor(fallback);
  if (!c) return "rgba(0, 0, 0, 0)";
  const a = Math.round(c.a * Math.min(1, Math.max(0, alpha)) * 1000) / 1000;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
}

interface ThemeMediaQuery {
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
  addListener?: (listener: () => void) => void;
  removeListener?: (listener: () => void) => void;
}

/** 會讓圖表顏色改變的媒體查詢：作業系統換淺色／深色（選「跟隨系統」時），以及列印（一律用淺色） */
export const CHART_THEME_MEDIA_QUERIES = ["(prefers-color-scheme: light)", "print"] as const;

/**
 * 圖表顏色可能改變時通知 onChange：
 * 1. 導覽列切換、別的分頁改了（lib/theme.ts 的 subscribeThemeChoice，通知時 data-theme 已經設好）；
 * 2. 選「跟隨系統」時作業系統換了淺色／深色（lib/theme.ts 不會通知這個，CSS 自己跟著換）；
 * 3. 列印前後（列印一律用淺色，canvas 要在瀏覽器拍下列印畫面之前就重畫好，所以 onChange 要同步重畫）。
 * 回傳取消訂閱的函式。沒有 window（伺服器端）時什麼都不做。
 */
export function subscribeChartTheme(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const unsubscribeChoice = subscribeThemeChoice(onChange);
  const queries: ThemeMediaQuery[] =
    typeof window.matchMedia === "function" ? CHART_THEME_MEDIA_QUERIES.map((q) => window.matchMedia(q) as ThemeMediaQuery) : [];
  for (const query of queries) {
    if (query.addEventListener) query.addEventListener("change", onChange);
    else query.addListener?.(onChange);
  }
  window.addEventListener("beforeprint", onChange);
  window.addEventListener("afterprint", onChange);
  return () => {
    unsubscribeChoice();
    for (const query of queries) {
      if (query.removeEventListener) query.removeEventListener("change", onChange);
      else query.removeListener?.(onChange);
    }
    window.removeEventListener("beforeprint", onChange);
    window.removeEventListener("afterprint", onChange);
  };
}
