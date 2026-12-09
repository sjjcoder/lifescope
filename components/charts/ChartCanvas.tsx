"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  CategoryScale,
  Chart,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartDataset,
  type ChartOptions,
  type Plugin,
  type ScriptableContext,
  type TooltipModel,
} from "chart.js";
import {
  formatAxisMoney,
  tooltipFromTable,
  tooltipText,
  yearTickLabel,
  type ChartModelBase,
  type ChartReference,
  type EventMarker,
} from "@/lib/chartData";
import {
  CHART_COLORS,
  CHART_FONT_SIZE,
  readChartColors,
  readChartFontFamily,
  subscribeChartTheme,
  withAlpha,
  type ChartColorKey,
  type ChartColors,
} from "@/lib/chartTheme";

// 只註冊用到的元件（Chart.js 4 可以 tree-shake）：折線圖、線段、滑過時的圓點、類別 X 軸（第幾年）、數值 Y 軸（金額）、
// 色帶與面積的填色、提示框（只用它算出滑到哪一年，畫面上的提示框是下面的 HTML）。
// 不用 chart.js/auto（會把所有圖表類型都打包進來），也不註冊 Legend（圖例改用 HTML，字可以換行、跟著主題變色）。
Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Filler, Tooltip);

type LineChart = Chart<"line", Array<number | null>, number>;
export type LineDataset = ChartDataset<"line", Array<number | null>>;

/** 圖例的一項。顏色用 lib/chartTheme.ts 的 key，HTML 這邊直接用同一個 CSS 變數（主題一換自動跟著變） */
export interface LegendItem {
  label: string;
  /** 線（或色帶邊線）的顏色 */
  line: ChartColorKey;
  style: "solid" | "dashed" | "band";
  /** style 為 band（色帶）時的填色 */
  band?: ChartColorKey;
}

/** 參考線的樣式：線的顏色與字的顏色都要在 check-contrast 量過（CHART_COLORS 的 kind 標明） */
const REFERENCE_STYLE: Record<ChartReference["tone"], { line: ChartColorKey; text: ChartColorKey; dash: number[] }> = {
  danger: { line: "zero", text: "dangerText", dash: [5, 5] },
  muted: { line: "muted", text: "mutedText", dash: [4, 4] },
  target: { line: "secondary", text: "targetText", dash: [4, 4] },
};

interface LineOptions {
  width?: number;
  dash?: number[];
  fill?: LineDataset["fill"];
  background?: LineDataset["backgroundColor"];
  /** 滑過時要不要畫圓點（色帶的邊線不畫，只畫真正的線） */
  hoverPoint?: boolean;
}

/** 一條線的共用設定：平滑曲線（同 Recharts 的 monotone）、平常不畫點、滑過時畫一個 6px 的點 */
export function lineDataset(label: string, data: Array<number | null>, color: string, colors: ChartColors, options: LineOptions = {}): LineDataset {
  const hoverRadius = options.hoverPoint === false ? 0 : 6;
  return {
    label,
    data,
    borderColor: color,
    borderWidth: options.width ?? 3,
    borderDash: options.dash ?? [],
    backgroundColor: options.background ?? color,
    fill: options.fill ?? false,
    cubicInterpolationMode: "monotone",
    pointRadius: 0,
    pointHoverRadius: hoverRadius,
    pointBackgroundColor: color,
    pointHoverBackgroundColor: color,
    pointBorderColor: colors.labelHalo,
    pointHoverBorderColor: colors.labelHalo,
    pointHoverBorderWidth: 2,
  };
}

/** 由上往下淡掉的面積填色（最濃處 alpha，到底部 0）。顏色讀不懂時用 CHART_COLORS 的退回值。 */
export function verticalGradient(color: string, alpha: number, key: ChartColorKey) {
  const fallback = CHART_COLORS[key].fallback;
  return (context: ScriptableContext<"line">) => {
    const { chart } = context;
    const area = chart.chartArea;
    if (!area) return withAlpha(color, 0, fallback);
    const gradient = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    gradient.addColorStop(0.05, withAlpha(color, alpha, fallback));
    gradient.addColorStop(0.95, withAlpha(color, 0, fallback));
    return gradient;
  };
}

// ---------------------------------------------------------------------------
// 參考線與事件標記：每個 Chart 物件一份狀態，給下面的外掛讀

interface MarkerPosition {
  year: number;
  x: number;
  y: number;
}

interface MarkerLayout {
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

interface Hooks {
  onTooltip: (args: { chart: Chart; tooltip: TooltipModel<"line"> }) => void;
  onMarkers: (layout: MarkerLayout) => void;
}

type DatasetBuilder<M> = (model: M, colors: ChartColors) => LineDataset[];

interface Latest<M extends ChartModelBase> {
  model: M;
  datasets: DatasetBuilder<M>;
  markers: EventMarker[];
}

function buildOptions(model: ChartModelBase, colors: ChartColors, font: string, onTooltip: Hooks["onTooltip"]): ChartOptions<"line"> {
  // Y 軸一定要包含參考線（目標、0 元），否則線落在圖外面就看不到
  const yRefs = model.references.filter((r) => r.axis === "y").map((r) => r.value);
  const tickFont = { size: CHART_FONT_SIZE.axis, family: font };
  return {
    responsive: true,
    maintainAspectRatio: false,
    // 不做動畫：拖滑桿時圖立刻跟上；也不必另外處理「減少動態效果」的設定
    animation: false,
    interaction: { mode: "index", intersect: false },
    layout: { padding: { top: 12, right: 16, left: 4 } },
    plugins: {
      // 畫面上的提示框是 HTML（ChartCanvas 底下的 .chart-tooltip），Chart.js 只告訴我們滑到哪一年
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
        suggestedMin: yRefs.length > 0 ? Math.min(...yRefs) : undefined,
        suggestedMax: yRefs.length > 0 ? Math.max(...yRefs) : undefined,
        grid: { color: colors.grid, lineWidth: 1, drawTicks: false },
        border: { display: false, dash: [3, 3] },
        ticks: {
          color: colors.axisText,
          font: tickFont,
          padding: 8,
          maxTicksLimit: 7,
          callback: (value) => formatAxisMoney(Number(value)),
        },
      },
    },
  };
}

/** 讀目前主題的顏色與字型，套到圖上重畫（資料改變、主題改變都走這裡） */
function applyChart<M extends ChartModelBase>(chart: LineChart, latest: Latest<M>, hooks: Hooks) {
  const colors = readChartColors();
  const font = readChartFontFamily(chart.canvas);
  overlays.set(chart, {
    years: latest.model.years,
    references: latest.model.references,
    colors,
    font,
    markers: latest.markers,
    onMarkers: hooks.onMarkers,
  });
  chart.data = { labels: latest.model.years, datasets: latest.datasets(latest.model, colors) };
  chart.options = buildOptions(latest.model, colors, font, hooks.onTooltip);
  chart.update();
}

/** 用鍵盤選到第 index 年：和滑鼠滑到那一年一樣，讓 Chart.js 標出那一年的點並送出提示框 */
function activateIndex(chart: LineChart, index: number | null) {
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

// ---------------------------------------------------------------------------

interface TipState {
  index: number;
  x: number;
  width: number;
}

const EMPTY_LAYOUT: MarkerLayout = { positions: [], width: 0, height: 0 };

function sameLayout(a: MarkerLayout, b: MarkerLayout): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.positions.length === b.positions.length &&
    a.positions.every((p, i) => p.year === b.positions[i].year && p.x === b.positions[i].x && p.y === b.positions[i].y)
  );
}

/**
 * Chart.js 的 canvas，加上 HTML 的提示框、圖例、事件標記按鈕與操作說明。四張圖共用。
 *
 * - 只在瀏覽器執行：Chart 在 useEffect 裡建立、在 cleanup 裡 destroy；伺服器端只輸出空的 canvas，不碰 window。
 * - 資料（model）改變：同一個 Chart 換資料重畫。主題改變（subscribeChartTheme）：重讀 CSS 變數、同步重畫
 *   （列印前也要在瀏覽器拍下畫面之前畫好，所以不經過 React state）。
 * - 提示框：點一下、手指點、滑鼠滑過、鍵盤 ← → 都會出現；內容就是「用表格看」的那一列（tooltipFromTable）。
 * - canvas 是 role="img"，aria-label 是白話摘要；用鍵盤換年份時，旁邊看不見的 aria-live 區塊唸出那一年的數字。
 */
export default function ChartCanvas<M extends ChartModelBase>({
  model,
  datasets,
  legend,
  heightClass,
  markers,
  onMarkerClick,
  extraHint,
}: {
  model: M;
  /** 模組層級的函式（每次 render 都是同一個），把 model 轉成 Chart.js 的線 */
  datasets: DatasetBuilder<M>;
  legend: ReadonlyArray<LegendItem>;
  heightClass: string;
  markers?: EventMarker[];
  onMarkerClick?: (marker: EventMarker) => void;
  extraHint?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<LineChart | null>(null);
  const latestRef = useRef<Latest<M> | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [layout, setLayout] = useState<MarkerLayout>(EMPTY_LAYOUT);
  const [liveText, setLiveText] = useState("");
  const markerList = useMemo(() => markers ?? [], [markers]);

  // 交給 Chart.js 的回呼：只會呼叫 state setter（每次 render 都是同一個函式），所以整個元件只建一份
  const hooks = useMemo<Hooks>(
    () => ({
      onTooltip: ({ chart, tooltip }) => {
        const index = tooltip.opacity === 0 ? undefined : tooltip.dataPoints?.[0]?.dataIndex;
        if (index === undefined) {
          setTip(null);
          return;
        }
        const next = { index, x: tooltip.caretX, width: chart.width };
        setTip((prev) => (prev && prev.index === next.index && prev.x === next.x && prev.width === next.width ? prev : next));
      },
      onMarkers: (next) => setLayout((prev) => (sameLayout(prev, next) ? prev : next)),
    }),
    [],
  );

  // 建立與銷毀（只在瀏覽器）；主題改變時同步重畫
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const chart: LineChart = new Chart(canvas, {
      type: "line",
      data: { labels: [], datasets: [] },
      options: { responsive: true, maintainAspectRatio: false, animation: false },
      plugins: [overlayPlugin],
    });
    chartRef.current = chart;
    if (latestRef.current) applyChart(chart, latestRef.current, hooks);
    const unsubscribe = subscribeChartTheme(() => {
      if (latestRef.current) applyChart(chart, latestRef.current, hooks);
    });
    return () => {
      unsubscribe();
      overlays.delete(chart);
      chart.destroy();
      chartRef.current = null;
    };
  }, [hooks]);

  // 資料改變：同一個 Chart 換資料重畫
  useEffect(() => {
    latestRef.current = { model, datasets, markers: markerList };
    if (chartRef.current) applyChart(chartRef.current, latestRef.current, hooks);
  }, [model, datasets, markerList, hooks]);

  const count = model.years.length;
  const content = tip ? tooltipFromTable(model.table, tip.index) : null;

  const onKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const chart = chartRef.current;
    if (!chart || count === 0) return;
    const current = tip?.index;
    let next: number | null;
    switch (event.key) {
      case "ArrowRight":
        next = current === undefined ? 0 : Math.min(count - 1, current + 1);
        break;
      case "ArrowLeft":
        next = current === undefined ? count - 1 : Math.max(0, current - 1);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      case "Escape":
        next = null;
        break;
      default:
        return;
    }
    event.preventDefault();
    activateIndex(chart, next);
    if (next === null) {
      setTip(null);
      setLiveText("");
      return;
    }
    const nextContent = tooltipFromTable(model.table, next);
    setLiveText(nextContent ? tooltipText(nextContent) : "");
  };

  // 離開圖（按 Tab 走開、手指點到別的地方）就收起提示框
  const onBlur = () => {
    const chart = chartRef.current;
    if (chart && tip) activateIndex(chart, null);
    setTip(null);
  };

  const pct = tip && tip.width > 0 ? Math.min(100, Math.max(0, (tip.x / tip.width) * 100)) : 0;

  return (
    <div>
      <div className={`chart-frame ${heightClass}`}>
        <canvas
          ref={canvasRef}
          className="chart-canvas"
          role="img"
          aria-label={`${model.summary}。每一年的數字，可以按上面的「用表格看」。`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
        {layout.positions.map((position) => {
          const marker = markerList.find((m) => m.year === position.year);
          if (!marker) return null;
          const names = marker.names.join("、");
          const align = position.x < layout.width * 0.25 ? "start" : position.x > layout.width * 0.75 ? "end" : "center";
          return (
            <button
              key={marker.year}
              type="button"
              className="chart-marker"
              data-align={align}
              data-below={position.y < 56 ? "true" : undefined}
              style={{ left: position.x, top: position.y }}
              aria-label={`第 ${marker.year} 年的人生事件：${names}。按一下到這個事件的設定`}
              onClick={() => onMarkerClick?.(marker)}
            >
              <span className="chart-marker-dot" aria-hidden="true" />
              <span className="chart-marker-label" aria-hidden="true">
                🌟 {names}
              </span>
            </button>
          );
        })}
        {tip && content && (
          // 螢幕閱讀器改聽下面的 aria-live（鍵盤換年份時才唸），這裡不重複唸
          <div className="chart-tooltip no-print" aria-hidden="true" style={{ left: tip.x, transform: `translateX(-${pct}%)` }}>
            <p className="chart-tooltip-title">{content.title}</p>
            <dl>
              {content.items.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
      <ul className="chart-legend" aria-label="圖例">
        {legend.map((item) => (
          <li key={item.label}>
            <span
              aria-hidden="true"
              className={`chart-legend-swatch chart-legend-${item.style}`}
              style={
                item.style === "band"
                  ? { borderColor: `var(${CHART_COLORS[item.line].cssVar})`, backgroundColor: `var(${CHART_COLORS[item.band ?? item.line].cssVar})` }
                  : { borderTopColor: `var(${CHART_COLORS[item.line].cssVar})` }
              }
            />
            {item.label}
          </li>
        ))}
      </ul>
      <p className="chart-hint no-print">
        點一下圖上任何一年，就會顯示那一年的數字。用鍵盤時，先移到圖上，再按 ← → 鍵換年份。{extraHint ?? ""}
      </p>
      <p className="sr-only" aria-live="polite">
        {liveText}
      </p>
    </div>
  );
}
