// Chart.js 圖表的生命週期與設定：建立、換資料重畫、主題改變時重畫、銷毀，以及參考線外掛。
// components/charts/ChartCanvas.tsx 的兩個 useEffect 只呼叫這裡的 mountChart 與 applyChart。
//
// 放在純 TS 模組、不放在 ChartCanvas.tsx 的原因：.tsx 在 node --test 載入不了。
// 曾經的問題：這些程式寫在 ChartCanvas.tsx 裡，只能用讀原始碼的方式檢查。資料 effect 的相依少寫了 model
// （換了數字、圖卻不重畫），或扇形圖色帶填錯線，測試都抓不到。現在 tests/charts.test.ts 用真的 Chart.js 加假的 canvas
// 驗證：換 model 後 chart.data 換成新的、update 有被呼叫；主題改變會重畫；銷毀時取消訂閱。
//
// 只用可抹除的 TypeScript 語法，匯入路徑帶 .ts。

import {
  CategoryScale,
  Chart,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartOptions,
  type Plugin,
  type TooltipModel,
} from "chart.js";
import {
  formatAxisMoney,
  yAxisSuggestedRange,
  yearTickLabel,
  Y_TICK_LIMIT,
  type ChartModelBase,
  type ChartReference,
  type EventMarker,
} from "./chartData.ts";
import type { DatasetBuilder, LineDataset } from "./chartDatasets.ts";
import {
  CHART_FONT_SIZE,
  readChartColors,
  readChartFontFamily,
  subscribeChartTheme,
  type ChartColorKey,
  type ChartColors,
} from "./chartTheme.ts";

// 只註冊用到的元件（Chart.js 4 可以 tree-shake）：折線圖、線段、滑過時的圓點、類別 X 軸（第幾年）、數值 Y 軸（金額）、
// 色帶與面積的填色、提示框（只用它算出滑到哪一年，畫面上的提示框是 ChartCanvas 的 HTML）。
// 不用 chart.js/auto（會把所有圖表類型都打包進來），也不註冊 Legend（圖例改用 HTML，字可以換行、跟著主題變色）。
Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Filler, Tooltip);

export type LineChart = Chart<"line", Array<number | null>, number>;

/** 參考線的樣式：線的顏色與字的顏色都要在 check-contrast 量過（CHART_COLORS 的 kind 標明） */
const REFERENCE_STYLE: Record<ChartReference["tone"], { line: ChartColorKey; text: ChartColorKey; dash: number[] }> = {
  danger: { line: "zero", text: "dangerText", dash: [5, 5] },
  muted: { line: "muted", text: "mutedText", dash: [4, 4] },
  target: { line: "secondary", text: "targetText", dash: [4, 4] },
};

// ---------------------------------------------------------------------------
// 參考線與事件標記：每個 Chart 物件一份狀態，給下面的外掛讀

interface MarkerPosition {
  year: number;
  x: number;
  y: number;
}

/** 事件標記在圖上的位置（像素），交給 ChartCanvas 畫成 HTML 按鈕 */
export interface MarkerLayout {
  positions: MarkerPosition[];
  width: number;
  height: number;
}

interface OverlayState {
  years: number[];
  references: ChartReference[];
  colors: ChartColors;
  font: string;
  markers: EventMarker[];
  onMarkers: (layout: MarkerLayout) => void;
}

const overlays = new WeakMap<object, OverlayState>();

/** 落在這個方框裡的資料點有幾個（每條線、每一年各算一個） */
function pointsInside(chart: LineChart, left: number, right: number, top: number, bottom: number): number {
  let count = 0;
  for (const meta of chart.getSortedVisibleDatasetMetas()) {
    for (const point of meta.data) {
      if (point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) count += 1;
    }
  }
  return count;
}

/** 參考線（0 元、房貸繳清、目標）：畫在所有線的上面。字外面描一圈卡片底色，底下是色帶或線也看得清楚。 */
function drawReferences(chart: LineChart, state: OverlayState) {
  const { ctx, chartArea: area, scales } = chart;
  if (!area || !scales.x || !scales.y) return;
  ctx.save();
  ctx.font = `600 ${CHART_FONT_SIZE.label}px ${state.font}`;
  for (const ref of state.references) {
    const style = REFERENCE_STYLE[ref.tone];
    let x1: number;
    let x2: number;
    let y1: number;
    let y2: number;
    if (ref.axis === "y") {
      const py = scales.y.getPixelForValue(ref.value);
      if (!(py >= area.top - 0.5 && py <= area.bottom + 0.5)) continue;
      [x1, x2, y1, y2] = [area.left, area.right, py, py];
    } else {
      const index = state.years.indexOf(ref.value);
      if (index < 0) continue;
      const px = scales.x.getPixelForValue(index);
      if (!(px >= area.left - 0.5 && px <= area.right + 0.5)) continue;
      [x1, x2, y1, y2] = [px, px, area.top, area.bottom];
    }
    ctx.beginPath();
    ctx.setLineDash(style.dash);
    ctx.lineWidth = 2;
    ctx.strokeStyle = state.colors[style.line];
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // 標籤：水平線的字放在線的上方（太靠上就放到下方），左右兩端選壓到比較少資料點的那一邊
    // （例如扇形圖的線都從 0 元附近出發，「0 元：錢用完」放左邊會壓在線的起點上）；
    // 垂直線的字放在線的右邊頂端（超出右邊就放左邊）
    ctx.setLineDash([]);
    const width = ctx.measureText(ref.label).width;
    let tx: number;
    let ty: number;
    ctx.textAlign = "left";
    if (ref.axis === "y") {
      ty = y1 - 6;
      ctx.textBaseline = "bottom";
      if (ty - CHART_FONT_SIZE.label < area.top) {
        ty = y1 + 6;
        ctx.textBaseline = "top";
      }
      const top = ctx.textBaseline === "bottom" ? ty - CHART_FONT_SIZE.label - 4 : ty - 2;
      const bottom = top + CHART_FONT_SIZE.label + 6;
      const leftHits = pointsInside(chart, area.left, area.left + width + 12, top, bottom);
      const rightHits = pointsInside(chart, area.right - width - 12, area.right, top, bottom);
      if (rightHits < leftHits) {
        tx = area.right - 6;
        ctx.textAlign = "right";
      } else {
        tx = area.left + 6;
      }
    } else {
      tx = x1 + 6;
      ty = area.top + 4;
      ctx.textBaseline = "top";
      if (tx + width > area.right) {
        tx = x1 - 6;
        ctx.textAlign = "right";
      }
    }
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = state.colors.labelHalo;
    ctx.strokeText(ref.label, tx, ty);
    ctx.fillStyle = state.colors[style.text];
    ctx.fillText(ref.label, tx, ty);
  }
  ctx.restore();
}

function markerLayout(chart: LineChart, state: OverlayState): MarkerLayout {
  const { scales } = chart;
  const positions: MarkerPosition[] = [];
  if (scales.x && scales.y) {
    for (const marker of state.markers) {
      const index = state.years.indexOf(marker.year);
      if (index < 0) continue;
      const x = scales.x.getPixelForValue(index);
      const y = scales.y.getPixelForValue(marker.value);
      if (Number.isFinite(x) && Number.isFinite(y)) positions.push({ year: marker.year, x: Math.round(x), y: Math.round(y) });
    }
  }
  return { positions, width: chart.width, height: chart.height };
}

const overlayPlugin: Plugin<"line"> = {
  id: "lifescopeOverlay",
  // 版面（含視窗大小改變）算好以後，把事件標記的位置交給 React 畫成按鈕
  afterUpdate(chart) {
    const state = overlays.get(chart);
    if (state) state.onMarkers(markerLayout(chart as LineChart, state));
  },
  afterDatasetsDraw(chart) {
    const state = overlays.get(chart);
    if (state) drawReferences(chart as LineChart, state);
  },
};

// ---------------------------------------------------------------------------
// 設定

/** 交給 Chart.js 的回呼（ChartCanvas 用 useMemo 建一份，只會呼叫 state setter） */
export interface ChartHooks {
  onTooltip: (args: { chart: Chart; tooltip: TooltipModel<"line"> }) => void;
  onMarkers: (layout: MarkerLayout) => void;
}

/** 圖上要畫的東西：model（數字）、datasets（怎麼畫成線）、事件標記 */
export interface ChartContent<M extends ChartModelBase> {
  model: M;
  datasets: DatasetBuilder<M>;
  markers: EventMarker[];
}

export function buildOptions(
  model: ChartModelBase,
  datasets: LineDataset[],
  colors: ChartColors,
  font: string,
  onTooltip: ChartHooks["onTooltip"],
): ChartOptions<"line"> {
  // Y 軸一定要包含參考線（目標、0 元），否則線落在圖外面就看不到；
  // 資料全是 0（或都不到 1 萬元）時至少畫到 1 萬元，刻度才不會變成「0、0、0、1 元、1 元、1 元」
  const yRefs = model.references.filter((r) => r.axis === "y").map((r) => r.value);
  const yRange = yAxisSuggestedRange(datasets.flatMap((dataset) => dataset.data), yRefs);
  const tickFont = { size: CHART_FONT_SIZE.axis, family: font };
  return {
    responsive: true,
    maintainAspectRatio: false,
    // 不做動畫：拖滑桿時圖立刻跟上；也不必另外處理「減少動態效果」的設定
    animation: false,
    interaction: { mode: "index", intersect: false },
    layout: { padding: { top: 12, right: 16, left: 4 } },
    plugins: {
      // 畫面上的提示框是 HTML（ChartCanvas 的 .chart-tooltip），Chart.js 只告訴我們滑到哪一年
      tooltip: { enabled: false, external: onTooltip },
      // 色帶與面積先畫，所有線畫在它們上面（check-contrast 量的就是「線在色帶上」）
      filler: { propagate: false, drawTime: "beforeDatasetsDraw" },
    },
    scales: {
      x: {
        type: "category",
        grid: { display: false },
        border: { display: false },
        ticks: {
          color: colors.axisText,
          font: tickFont,
          maxRotation: 0,
          autoSkip: true,
          autoSkipPadding: 16,
          callback: (value) => {
            const year = model.years[Number(value)];
            return year === undefined ? "" : yearTickLabel(year);
          },
        },
      },
      y: {
        type: "linear",
        beginAtZero: true,
        suggestedMin: yRange.suggestedMin,
        suggestedMax: yRange.suggestedMax,
        grid: { color: colors.grid, lineWidth: 1, drawTicks: false },
        border: { display: false, dash: [3, 3] },
        ticks: {
          color: colors.axisText,
          font: tickFont,
          padding: 8,
          maxTicksLimit: Y_TICK_LIMIT,
          // 刻度只用整數元：不會出現 0.2、0.4 這種四捨五入後重複的刻度
          precision: 0,
          callback: (value) => formatAxisMoney(Number(value)),
        },
      },
    },
  };
}

/** 讀目前主題的顏色與字型，套到圖上重畫（資料改變、主題改變都走這裡） */
export function applyChart<M extends ChartModelBase>(chart: LineChart, content: ChartContent<M>, hooks: ChartHooks) {
  const colors = readChartColors();
  const font = readChartFontFamily(chart.canvas);
  overlays.set(chart, {
    years: content.model.years,
    references: content.model.references,
    colors,
    font,
    markers: content.markers,
    onMarkers: hooks.onMarkers,
  });
  const datasets = content.datasets(content.model, colors);
  chart.data = { labels: content.model.years, datasets };
  chart.options = buildOptions(content.model, datasets, colors, font, hooks.onTooltip);
  chart.update();
}

/**
 * 建立圖表（只在瀏覽器的 useEffect 裡呼叫）：已經有資料就先畫；主題一換（subscribe）就用最新的資料重畫
 * （列印前也要在瀏覽器拍下畫面之前畫好，所以同步重畫、不經過 React state）。
 * 回傳的 dispose 給 useEffect 的 cleanup：取消訂閱、銷毀圖表。subscribe 可以換掉，測試用。
 */
export function mountChart<M extends ChartModelBase>(
  canvas: HTMLCanvasElement,
  hooks: ChartHooks,
  latest: () => ChartContent<M> | null,
  subscribe: (onChange: () => void) => () => void = subscribeChartTheme,
): { chart: LineChart; dispose: () => void } {
  const chart: LineChart = new Chart(canvas, {
    type: "line",
    data: { labels: [], datasets: [] },
    options: { responsive: true, maintainAspectRatio: false, animation: false },
    plugins: [overlayPlugin],
  });
  const first = latest();
  if (first) applyChart(chart, first, hooks);
  const unsubscribe = subscribe(() => {
    const content = latest();
    if (content) applyChart(chart, content, hooks);
  });
  return {
    chart,
    dispose: () => {
      unsubscribe();
      overlays.delete(chart);
      chart.destroy();
    },
  };
}

/** 用鍵盤選到第 index 年：和滑鼠滑到那一年一樣，讓 Chart.js 標出那一年的點並送出提示框 */
export function activateIndex(chart: LineChart, index: number | null) {
  const elements =
    index === null
      ? []
      : chart.data.datasets.flatMap((dataset, datasetIndex) => {
          const value = dataset.data[index];
          return chart.isDatasetVisible(datasetIndex) && value !== null && value !== undefined ? [{ datasetIndex, index }] : [];
        });
  const first = elements[0];
  const point = first ? chart.getDatasetMeta(first.datasetIndex).data[index ?? 0] : undefined;
  chart.setActiveElements(elements);
  chart.tooltip?.setActiveElements(elements, { x: point?.x ?? 0, y: point?.y ?? 0 });
  chart.update();
}
