// 圖表與「用表格看」共用的資料：每張圖先算出一個 model，圖上的線、提示框、表格、螢幕閱讀器的摘要都從它取。
//
// 曾經的問題（Recharts 版的資產成長曲線）：圖、提示框、表格各算各的——
// - 圖用四捨五入到「萬」的值，表格用原始數字；
// - 「有沒有貸款」判斷了三次：表格看 loanBalance > 0，「投資帳戶總市值」那條線和虛線看四捨五入後的萬 > 0，
//   不到 5,000 元的貸款表格有欄位、圖卻沒有線；
// - 提示框的事件只比對 e.year === 那一年（收入中斷的第二年以後看不到），金額是事件原本的金額
//   （有保險理賠、試算實際計入 0 元時，提示框照樣寫 -60 萬）；
// - portfolioValue 用真值判斷（剛好 0 元時被換成帳面淨資產）；
// - 提示框還有一段處理 eventImpact 的程式，但圖上根本沒有那條線，永遠不會執行。
// 現在：提示框直接顯示表格的那一列（tooltipFromTable），三處用同一個 hasLoan，portfolioValue 用 ??。
// tests/chartData.test.ts 驗證。
//
// 純函式、不碰 DOM、不載入 Chart.js：tests/chartData.test.ts 直接用 `node --test` 驗證。
// 只用可抹除的 TypeScript 語法，匯入路徑帶 .ts（與 lib/money.ts 相同的理由）。

import { formatTWD, isEventActiveInYear, type CustomEvent, type HousingCompareData, type YearlyData } from "./calculator.ts";
import { groupThousands } from "./mcSummary.ts";
import { formatMoneyReading, formatWanCell } from "./money.ts";

/** 圖表的同一份數字，改用表格呈現（每一列是一年） */
export interface ChartTableData {
  /** 表格標題：說清楚這是哪張圖的數字 */
  caption: string;
  /** 第一欄（每一列的標題）的欄名，例如「年」 */
  rowHeader: string;
  /** 其他欄的欄名 */
  columns: string[];
  rows: { label: string; cells: string[] }[];
  /**
   * 值是文字、可以換行的欄（columns 的位置，例如「這一年的事件」裡的事件名稱）。
   * 其他欄都是金額：提示框裡整個金額放在同一行（「1 億 2,346 萬」不會拆成兩行）。
   */
  wrapColumns?: number[];
}

/** 圖上的參考線：x 軸是「第幾年」，y 軸是金額（元）。tone 決定線和字的顏色（components/charts/ChartCanvas.tsx） */
export interface ChartReference {
  axis: "x" | "y";
  value: number;
  label: string;
  tone: "danger" | "muted" | "target";
}

/** 每張圖都有的部分 */
export interface ChartModelBase {
  /** 圖的名稱（鍵盤選年份那一格的名稱：「資產成長曲線：選年份看數字」） */
  name: string;
  /** X 軸：每一個點是第幾年 */
  years: number[];
  table: ChartTableData;
  /** 螢幕閱讀器唸的摘要（canvas 的 aria-label） */
  summary: string;
  references: ChartReference[];
}

/** 列名：第 0 年就是現在 */
export function yearRowLabel(year: number): string {
  return year === 0 ? "現在（第 0 年）" : `第 ${year} 年`;
}

/** X 軸刻度 */
export function yearTickLabel(year: number): string {
  return `第 ${year} 年`;
}

/** 畫在圖上的值：不是有限數字（NaN、Infinity）就是 null，Chart.js 會在那裡斷開，不會讓整張圖壞掉 */
export function toPlotValue(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export interface TooltipContent {
  title: string;
  items: { label: string; value: string }[];
}

/**
 * 提示框的內容：就是表格的第 index 列（標題是列名，每一項是「欄名：格子」）。
 * 圖和表格因此不可能說出不一樣的數字。index 超出範圍回傳 null。
 */
export function tooltipFromTable(table: ChartTableData, index: number): TooltipContent | null {
  const row = Number.isInteger(index) ? table.rows[index] : undefined;
  if (!row) return null;
  return {
    title: row.label,
    items: table.columns.map((label, i) => ({ label, value: row.cells[i] ?? "—" })),
  };
}

/** 提示框的白話版（給螢幕閱讀器唸）：「第 3 年。帳面淨資產：120 萬。…」 */
export function tooltipText(content: TooltipContent): string {
  return [content.title, ...content.items.map((item) => `${item.label}：${item.value}`)].join("。") + "。";
}

/**
 * Y 軸刻度：1 億以上用「億」，1 萬以上用「萬」，不到 1 萬用「元」；負數前面加「負 」（「負 200 萬」）。
 * 刻度是 Chart.js 挑的整齊數字（0、200 萬、1.5 億），小數只留需要的位數。
 * 曾經的問題：Recharts 版寫 `${val} 萬`，金額很大時 val 變成 1e+21 這種科學記號；這裡整數部分一律用 groupThousands（BigInt），不會出現 e+。
 * 曾經的問題：負數寫成「-200 萬」。刻度是 14px 的灰字，細小的連字號很容易看漏，被讀成正的 200 萬；
 * 同一張圖的提示框、表格（formatWanCell）和輸入框讀數（formatMoneyReading）都寫「負 」，這裡跟著一致。
 */
export function formatAxisMoney(value: number): string {
  if (!Number.isFinite(value)) return "";
  const yuan = Math.round(Math.abs(value));
  if (yuan === 0) return "0";
  const sign = value < 0 ? "負 " : "";
  if (yuan >= 1e8) return `${sign}${withFraction(yuan, 1e8, 8)} 億`;
  if (yuan >= 1e4) return `${sign}${withFraction(yuan, 1e4, 4)} 萬`;
  return `${sign}${groupThousands(yuan)} 元`;
}

/** Y 軸至少要涵蓋的金額（元）：所有數字都不到這個數時，刻度照這個範圍畫 */
export const MIN_AXIS_SPAN = 10_000;
/** Y 軸最多幾個刻度 */
export const Y_TICK_LIMIT = 7;

/**
 * Y 軸的建議範圍（Chart.js 的 suggestedMin／suggestedMax：資料超出時圖會自動放大，所以只會加寬、不會切掉資料）。
 * - 一定包含參考線（目標、0 元），否則線落在圖外面就看不到。
 * - 圖上所有數字（含參考線）的絕對值都不到 1 萬元時，至少畫到 1 萬元；有負數時往下也至少畫到負 1 萬元。
 * 曾經的問題：現有資產和月投資額都拉到 0（兩個滑桿的最小值）時，資產全是 0，Chart.js 把範圍改成 0～1，
 * 刻度 0、0.2、0.4…1 四捨五入到元以後變成「0、0、0、1 元、1 元、1 元」。
 * 刻度另外要設 precision: 0（components/charts/ChartCanvas.tsx），不會出現不到 1 元的刻度。
 */
export function yAxisSuggestedRange(
  values: ReadonlyArray<number | null | undefined>,
  references: ReadonlyArray<number> = [],
): { suggestedMin?: number; suggestedMax?: number } {
  let min: number | undefined;
  let max: number | undefined;
  for (const value of references) {
    if (!Number.isFinite(value)) continue;
    min = min === undefined ? value : Math.min(min, value);
    max = max === undefined ? value : Math.max(max, value);
  }
  let maxAbs = 0;
  let hasNegative = false;
  let hasPositive = false;
  for (const value of [...values, ...references]) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    maxAbs = Math.max(maxAbs, Math.abs(value));
    if (value < 0) hasNegative = true;
    if (value > 0) hasPositive = true;
  }
  if (maxAbs < MIN_AXIS_SPAN) {
    if (hasNegative) min = Math.min(min ?? 0, -MIN_AXIS_SPAN);
    if (hasPositive || !hasNegative) max = Math.max(max ?? 0, MIN_AXIS_SPAN);
  }
  return { suggestedMin: min, suggestedMax: max };
}

/**
 * yuan ÷ unit，整數部分加千分位，小數最多 digits 位（去掉結尾的 0）。yuan 已經是整數，不會有浮點誤差的長尾巴。
 * 曾經的問題：超過 Number.MAX_SAFE_INTEGER（約 9 千兆）的金額，double 已經表示不了每一元，餘數算出來是誤差，
 * 刻度變成「9,990,000,000,000,000.134217728 億」。這麼大的金額只寫整數（四捨五入到 unit）。
 */
function withFraction(yuan: number, unit: number, digits: number): string {
  if (yuan > Number.MAX_SAFE_INTEGER) return groupThousands(Math.round(yuan / unit));
  const whole = Math.floor(yuan / unit);
  const rest = yuan - whole * unit;
  const fraction = rest > 0 ? String(rest).padStart(digits, "0").replace(/0+$/, "") : "";
  return fraction === "" ? groupThousands(whole) : `${groupThousands(whole)}.${fraction}`;
}

// ---------------------------------------------------------------------------
// 資產成長曲線（components/charts/ProjectionChart.tsx）

/** 圖上的人生事件標記：同一年有好幾個事件時合成一個，點下去跳到那一年的第一個事件 */
export interface EventMarker {
  year: number;
  /** 第一個事件在 events 陣列裡的位置（頁面用 life-event-年-位置 找到它的設定） */
  index: number;
  names: string[];
  /** 標記畫在「換算成今天的購買力」那條線上（元） */
  value: number;
}

/** 事件標記按鈕的大小（易讀標準：可點的東西 ≥ 44px） */
export const MARKER_BUTTON_SIZE = 44;
/** 兩顆標記按鈕中心至少相距多少（44px 按鈕＋易讀標準的 8px 間距） */
export const MARKER_MIN_DISTANCE = MARKER_BUTTON_SIZE + 8;
/** 名稱標籤最寬多少（app/globals.css 的 .chart-marker-label：max-width 10em、字 14px） */
const MARKER_LABEL_MAX_WIDTH = 140;
/** 兩個標籤之間至少留多少空白 */
export const MARKER_LABEL_GAP = 8;

/** 事件標記在圖上的位置（像素，相對於圖框左上角） */
export interface MarkerPoint {
  marker: EventMarker;
  x: number;
  y: number;
}

/** 圖上的一顆事件標記按鈕：靠得太近的標記合成一顆 */
export interface MarkerButton {
  /** 這顆按鈕代表的事件（依年份排）；按下去跳到第一個（最早的） */
  markers: EventMarker[];
  x: number;
  y: number;
  /** 名稱標籤對齊按鈕的哪一邊：靠左、靠右的按鈕往圖內對齊，標籤不會超出圖框 */
  align: "start" | "center" | "end";
  /** 按鈕太靠近圖的上緣時，標籤放到下面 */
  below: boolean;
  /** 看得到的標籤：「🌟 結婚、買房」；會碰到左邊的標籤時只留「🌟」；連 🌟 都放不下時是 null（名稱看提示框與表格） */
  label: string | null;
  /** 螢幕閱讀器唸的名稱：列出每一個事件的年份與名稱 */
  ariaLabel: string;
}

/** 估計標籤的寬度（px）：中文字 14px、emoji 約 20px、英數字約 9px，加左右 padding；寧可估大，標籤才不會疊在一起 */
function estimateLabelWidth(text: string): number {
  let width = 8;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    width += code >= 0x1f000 ? 20 : code >= 0x2e80 ? 14 : 9;
  }
  return Math.min(MARKER_LABEL_MAX_WIDTH, width);
}

/** 標籤左右兩端的位置（估計值，和 .chart-marker-label 的 data-align 規則一致） */
export function markerLabelExtent(label: string, x: number, align: MarkerButton["align"]): [number, number] {
  const width = estimateLabelWidth(label);
  const half = MARKER_BUTTON_SIZE / 2;
  if (align === "start") return [x - half, x - half + width];
  if (align === "end") return [x + half - width, x + half];
  return [x - width / 2, x + width / 2];
}

function markerAriaLabel(markers: EventMarker[]): string {
  const first = markers[0];
  if (markers.length === 1) return `第 ${first.year} 年的人生事件：${first.names.join("、")}。按一下到這個事件的設定`;
  const parts = markers.map((m) => `第 ${m.year} 年 ${m.names.join("、")}`);
  return `人生事件：${parts.join("；")}。按一下到第 ${first.year} 年這個事件的設定`;
}

/**
 * 事件標記的按鈕與名稱怎麼擺（components/charts/ChartCanvas.tsx 用它畫 HTML 按鈕）。
 * - 中心相距不到 MARKER_MIN_DISTANCE（52px）的標記合成一顆按鈕，按鈕放在最早那個事件的位置，按下去跳到它。
 *   所以任兩顆按鈕的中心至少相距 52px：44px 的按鈕之間一定留 8px，不會互相蓋住、點不到。
 * - 名稱標籤由左往右擺，會碰到左邊已經擺好的標籤時，只留「🌟」；連 🌟 都放不下就不顯示（名稱看提示框與表格）。
 * 曾經的問題：每個事件各放一顆 44px 按鈕，手機上 30 年的圖每年只有約 7px，「第 3 年結婚、第 5 年買房」兩顆按鈕
 * 和名稱疊成一團，後面的按鈕蓋住前面的，前一個點不到。
 */
export function layoutMarkerButtons(points: ReadonlyArray<MarkerPoint>, frameWidth: number): MarkerButton[] {
  const sorted = points
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .slice()
    .sort((a, b) => a.x - b.x || a.marker.year - b.marker.year);

  const groups: MarkerPoint[][] = [];
  for (const point of sorted) {
    const group = groups[groups.length - 1];
    if (group && point.x - group[0].x < MARKER_MIN_DISTANCE) group.push(point);
    else groups.push([point]);
  }

  let lastLabelRight = Number.NEGATIVE_INFINITY;
  return groups.map((group) => {
    const anchor = group[0];
    const markers = group.map((p) => p.marker);
    const { x, y } = anchor;
    const align: MarkerButton["align"] = x < frameWidth * 0.25 ? "start" : x > frameWidth * 0.75 ? "end" : "center";
    let label: string | null = null;
    for (const candidate of [`🌟 ${markers.flatMap((m) => m.names).join("、")}`, "🌟"]) {
      const [left, right] = markerLabelExtent(candidate, x, align);
      if (left >= lastLabelRight + MARKER_LABEL_GAP) {
        label = candidate;
        lastLabelRight = right;
        break;
      }
    }
    return { markers, x, y, align, below: y < 56, label, ariaLabel: markerAriaLabel(markers) };
  });
}

export interface ProjectionModel extends ChartModelBase {
  /** 有沒有貸款：表格的兩欄、「投資帳戶總市值」那條線、「換算成今天的購買力」畫成虛線，三處都看這一個值 */
  hasLoan: boolean;
  hasEvents: boolean;
  assets: Array<number | null>;
  realAssets: Array<number | null>;
  invested: Array<number | null>;
  /** 投資帳戶總市值（含借的錢）；沒有貸款時是 null（不畫這條線） */
  portfolio: Array<number | null> | null;
  markers: EventMarker[];
}

/** 這一年有沒有貸款還沒還完。曾經的問題：圖用四捨五入到萬的值判斷，不到 5,000 元的貸款被當成沒有。 */
export function projectionHasLoan(data: YearlyData[]): boolean {
  return data.some((d) => (d.loanBalance ?? 0) > 0);
}

/**
 * 表格「這一年的事件」：這一年有發生的事件名稱，加上試算實際計入的合計（YearlyData.eventImpact）。
 * 收入中斷會連續好幾年都算；有保險理賠的年份，試算實際計入 0。
 * 事件金額可能只有幾百元，用到「元」的讀法（formatMoneyReading），不四捨五入成萬。
 */
export function describeYearEvents(names: string[], impact: number): string {
  if (names.length === 0 && Math.abs(impact) < 0.5) return "—";
  const label = names.length > 0 ? names.join("、") : "事件";
  const amount = formatMoneyReading(Math.abs(impact)) ?? "—";
  if (amount === "0 元") return `${label}：合計 0 元`;
  return `${label}：${impact > 0 ? "收入" : "支出"} ${amount}`;
}

/** 這一年有發生的事件名稱：和 calculateProjection 用同一個規則（isEventActiveInYear） */
export function activeEventNames(events: CustomEvent[], year: number): string[] {
  return events.filter((e) => isEventActiveInYear(e, year)).map((e) => e.name || "事件");
}

export function buildProjectionModel(data: YearlyData[], events: CustomEvent[] = []): ProjectionModel | null {
  if (!data || data.length === 0) return null;
  const hasLoan = projectionHasLoan(data);
  const hasEvents = events.length > 0;

  const columns = ["帳面淨資產（還沒扣通膨）", "換算成今天的購買力（扣掉通膨）", "累計投入本金"];
  if (hasLoan) columns.push("投資帳戶總市值（含借的錢）", "還沒還完的貸款");
  if (hasEvents) columns.push("這一年的事件（實際計入）");

  const rows = data.map((d) => {
    const cells = [formatWanCell(d.assets), formatWanCell(d.realAssets), formatWanCell(d.invested)];
    // portfolioValue 剛好是 0 元時也要顯示 0，不能被換成帳面淨資產（?? 而不是 ||）
    if (hasLoan) cells.push(formatWanCell(d.portfolioValue ?? d.assets), formatWanCell(d.loanBalance ?? 0));
    if (hasEvents) cells.push(describeYearEvents(activeEventNames(events, d.year), d.eventImpact ?? 0));
    return { label: yearRowLabel(d.year), cells };
  });

  // 標記：事件開始的那一年（收入中斷也標在第一年），落在試算年數以外的不畫
  const markers: EventMarker[] = [];
  events.forEach((ev, index) => {
    const point = data.find((d) => d.year === ev.year);
    if (!point) return;
    const name = ev.name || "事件";
    const same = markers.find((m) => m.year === ev.year);
    if (same) same.names.push(name);
    else markers.push({ year: ev.year, index, names: [name], value: point.realAssets });
  });

  const last = data[data.length - 1];
  return {
    name: "資產成長曲線",
    years: data.map((d) => d.year),
    hasLoan,
    hasEvents,
    assets: data.map((d) => toPlotValue(d.assets)),
    realAssets: data.map((d) => toPlotValue(d.realAssets)),
    invested: data.map((d) => toPlotValue(d.invested)),
    portfolio: hasLoan ? data.map((d) => toPlotValue(d.portfolioValue ?? d.assets)) : null,
    markers,
    references: [],
    table: {
      caption: "資產成長曲線：每一年的數字",
      rowHeader: "年",
      columns,
      rows,
      // 事件名稱可能很長（「結婚、買房、生小孩：支出 1 億 2,345 萬元」），一行放不下時要能換行
      ...(hasEvents ? { wrapColumns: [columns.length - 1] } : {}),
    },
    summary: `資產成長曲線：第 ${last.year} 年帳面淨資產 ${formatTWD(last.assets)}，換算成今天的購買力 ${formatTWD(last.realAssets)}，累計投入本金 ${formatTWD(last.invested)}`,
  };
}

// ---------------------------------------------------------------------------
// 1,000 種未來的資產走勢（components/charts/FanChart.tsx）

export interface PercentileData {
  year: number;
  p90: number;
  p75: number;
  p50: number;
  p25: number;
  p10: number;
}

export interface FanModel extends ChartModelBase {
  p10: Array<number | null>;
  p25: Array<number | null>;
  p50: Array<number | null>;
  p75: Array<number | null>;
  p90: Array<number | null>;
}

export function buildFanModel(data: PercentileData[]): FanModel | null {
  if (!data || data.length === 0) return null;
  const last = data[data.length - 1];
  return {
    name: "1,000 種未來的資產走勢圖",
    years: data.map((d) => d.year),
    p10:data.map((d) => toPlotValue(d.p10)),
    p25: data.map((d) => toPlotValue(d.p25)),
    p50: data.map((d) => toPlotValue(d.p50)),
    p75: data.map((d) => toPlotValue(d.p75)),
    p90: data.map((d) => toPlotValue(d.p90)),
    references: [{ axis: "y", value: 0, label: "0 元：錢用完", tone: "danger" }],
    // 「用表格看」：同一份百分位數字，由差到好排成五欄
    table: {
      caption: "1,000 種未來：每一年的資產，由運氣差排到運氣好",
      rowHeader: "年",
      columns: ["運氣差（最差一成）", "比一般差一些", "一般情況（中位數）", "比一般好一些", "運氣好（最好一成）"],
      rows: data.map((d) => ({
        label: yearRowLabel(d.year),
        cells: [d.p10, d.p25, d.p50, d.p75, d.p90].map(formatWanCell),
      })),
    },
    summary: `1,000 種未來的資產走勢圖：第 ${last.year} 年，一般情況 ${formatTWD(last.p50)}，運氣差（最差一成）${formatTWD(last.p10)}，運氣好（最好一成）${formatTWD(last.p90)}`,
  };
}

// ---------------------------------------------------------------------------
// 租屋和買房（components/charts/CompareChart.tsx）

export interface CompareModel extends ChartModelBase {
  rent: Array<number | null>;
  buy: Array<number | null>;
}

/** 表格最後一欄：「租屋多 120 萬」「買房多 35 萬」；相差不到 0.5 萬就寫「差不多」 */
export function describeGap(rent: number, buy: number): string {
  const diff = rent - buy;
  if (Math.abs(diff) < 5000) return "差不多";
  return `${diff > 0 ? "租屋" : "買房"}多 ${formatWanCell(Math.abs(diff))}`;
}

export function buildCompareModel(data: HousingCompareData[], loanYears?: number, yearsToCompare?: number): CompareModel | null {
  if (!data || data.length === 0) return null;
  const last = data[data.length - 1];
  const references: ChartReference[] =
    loanYears && yearsToCompare && loanYears <= yearsToCompare
      ? [{ axis: "x", value: loanYears, label: `✨ 第 ${loanYears} 年房貸繳清`, tone: "muted" }]
      : [];
  return {
    name: "租屋和買房的淨資產",
    years: data.map((d) => d.year),
    rent:data.map((d) => toPlotValue(d.rentNetWorth)),
    buy: data.map((d) => toPlotValue(d.buyNetWorth)),
    references,
    table: {
      caption: "租屋和買房：每一年的淨資產",
      rowHeader: "年",
      columns: ["租屋的淨資產", "買房的淨資產", "哪個比較多"],
      rows: data.map((d) => ({
        label: yearRowLabel(d.year),
        cells: [formatWanCell(d.rentNetWorth), formatWanCell(d.buyNetWorth), describeGap(d.rentNetWorth, d.buyNetWorth)],
      })),
    },
    summary: `租屋或買房的淨資產比較：第 ${last.year} 年租屋 ${formatTWD(last.rentNetWorth)}，買房 ${formatTWD(last.buyNetWorth)}`,
  };
}

// ---------------------------------------------------------------------------
// 目標回推（components/charts/GoalComparisonChart.tsx）

export interface GoalTrajectoryPoint {
  year: number;
  current: number;
  required: number;
}

export interface GoalModel extends ChartModelBase {
  current: Array<number | null>;
  required: Array<number | null>;
}

export function buildGoalModel(data: GoalTrajectoryPoint[], targetAssets: number): GoalModel | null {
  if (!data || data.length === 0) return null;
  const last = data[data.length - 1];
  const target = formatWanCell(targetAssets);
  return {
    name: "目標回推對比",
    years: data.map((d) => d.year),
    current: data.map((d) => toPlotValue(d.current)),
    required: data.map((d) => toPlotValue(d.required)),
    // 目標線一定看得到：Y 軸會延伸到目標（Recharts 版目標比兩條線都高時，目標線直接不畫）
    references: Number.isFinite(targetAssets) ? [{ axis: "y", value: targetAssets, label: `🎯 目標 ${target}`, tone: "target" }] : [],
    table: {
      caption: `照目前步調和要達成目標的步調：每一年的資產（目標 ${target}）`,
      rowHeader: "年",
      columns: ["照目前步調", "要達成目標的步調"],
      rows: data.map((d) => ({
        label: yearRowLabel(d.year),
        cells: [formatWanCell(d.current), formatWanCell(d.required)],
      })),
    },
    summary: `目標回推對比：第 ${last.year} 年照目前步調可達 ${formatTWD(last.current)}，照要達成目標的步調為 ${formatTWD(last.required)}，目標 ${formatTWD(targetAssets)}`,
  };
}
