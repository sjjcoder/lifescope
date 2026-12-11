"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  layoutMarkerButtons,
  tooltipFromTable,
  tooltipText,
  type ChartModelBase,
  type EventMarker,
  type MarkerPoint,
} from "@/lib/chartData";
import type { DatasetBuilder } from "@/lib/chartDatasets";
import {
  activateIndex,
  applyChart,
  mountChart,
  type ChartContent,
  type ChartHooks,
  type LineChart,
  type MarkerLayout,
} from "@/lib/chartLifecycle";
import { CHART_COLORS, type ChartColorKey } from "@/lib/chartTheme";

// Chart.js 的設定、建立／換資料／主題重畫／銷毀、參考線外掛都在 lib/chartLifecycle.ts（node --test 測得到），
// 每張圖的線怎麼畫在 lib/chartDatasets.ts。這個元件只負責 React 的部分：兩個 useEffect、HTML 的提示框、圖例、事件標記。

/** 圖例的一項。顏色用 lib/chartTheme.ts 的 key，HTML 這邊直接用同一個 CSS 變數（主題一換自動跟著變） */
export interface LegendItem {
  label: string;
  /** 線（或色帶邊線）的顏色 */
  line: ChartColorKey;
  style: "solid" | "dashed" | "band";
  /** style 為 band（色帶）時的填色 */
  band?: ChartColorKey;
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
 *   （列印前也要在瀏覽器拍下畫面之前畫好，所以不經過 React state）。兩件事都在 lib/chartLifecycle.ts。
 * - 提示框：點一下、手指點、滑鼠滑過、鍵盤 ← → 都會出現；內容就是「用表格看」的那一列（tooltipFromTable）。
 *   大螢幕疊在圖的上方，所以不管焦點在哪裡，按 Esc 都能收起（WCAG 1.4.13）。
 *   窄螢幕（< 40rem，手機）不疊在圖上，放在圖框下方、跟著頁面排版（app/globals.css 的 .chart-tooltip）。
 *   曾經的問題：手機上也疊在圖上。圖框只有約 300px 寬，提示框寬到蓋住整張圖，金額還被拆成兩行（「1 億 2,346」「萬」）。
 * - 鍵盤與螢幕閱讀器：canvas 外面包一層 role="slider" 的框負責選年份，aria-valuetext 就是那一年的數字，
 *   aria-describedby 指到白話摘要與操作說明。
 *   曾經的問題：canvas 本身是 role="img"、tabIndex=0。img 不是可以操作的角色，NVDA／JAWS 移到上面時停在瀏覽模式，
 *   ← → 被閱讀器拿去移動虛擬游標，onKeyDown 不會執行，aria-live 的年份播報也就永遠不會出現。
 *   slider 會讓閱讀器自動切到焦點模式，數字由閱讀器直接唸出。
 * - 事件標記：靠得太近的合成一顆（lib/chartData.ts 的 layoutMarkerButtons），任兩顆按鈕之間一定留 8px。
 *   滑鼠移到標記上時，canvas 收到 mouseout、Chart.js 會清掉提示框，所以標記把滑鼠位置轉給 canvas（forwardHover）。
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
  const latestRef = useRef<ChartContent<M> | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [layout, setLayout] = useState<MarkerLayout>(EMPTY_LAYOUT);
  const summaryId = useId();
  const hintId = useId();
  const markerList = useMemo(() => markers ?? [], [markers]);

  // 交給 Chart.js 的回呼：只會呼叫 state setter（每次 render 都是同一個函式），所以整個元件只建一份
  const hooks = useMemo<ChartHooks>(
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

  // 建立與銷毀（只在瀏覽器）；主題改變時同步重畫（lib/chartLifecycle.ts 的 mountChart）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { chart, dispose } = mountChart(canvas, hooks, () => latestRef.current);
    chartRef.current = chart;
    return () => {
      dispose();
      chartRef.current = null;
    };
  }, [hooks]);

  // 資料改變：同一個 Chart 換資料重畫。相依要列出這裡讀到的每一個值（model、datasets、markerList、hooks），
  // 少了任何一個，那個值改變時圖就不會重畫（tests/charts.test.ts 檢查；換資料後 chart.data 有換、update 有呼叫，也在那裡驗證）
  useEffect(() => {
    latestRef.current = { model, datasets, markers: markerList };
    if (chartRef.current) applyChart(chartRef.current, latestRef.current, hooks);
  }, [model, datasets, markerList, hooks]);

  // 提示框開著時，不管焦點在哪裡（例如只是滑鼠停在圖上），按 Esc 都收起來（WCAG 1.4.13：蓋住內容的提示要能不移動滑鼠就關掉）。
  // 焦點在選年份的框上時，那裡的 onKeyDown 已經處理（preventDefault），這裡就不重複
  const tipOpen = tip !== null;
  useEffect(() => {
    if (!tipOpen) return;
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const chart = chartRef.current;
      if (chart) activateIndex(chart, null);
      setTip(null);
    };
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => document.removeEventListener("keydown", onDocumentKeyDown);
  }, [tipOpen]);

  const count = model.years.length;
  const content = tip ? tooltipFromTable(model.table, tip.index) : null;
  const firstYear = model.years[0] ?? 0;
  const lastYear = model.years[count - 1] ?? firstYear;

  // 事件標記：靠得太近的合成一顆，名稱放不下時只留 🌟（lib/chartData.ts）
  const markerButtons = useMemo(() => {
    const points: MarkerPoint[] = layout.positions.flatMap((position) => {
      const marker = markerList.find((m) => m.year === position.year);
      return marker ? [{ marker, x: position.x, y: position.y }] : [];
    });
    return layoutMarkerButtons(points, layout.width);
  }, [layout, markerList]);

  /**
   * 滑鼠移到事件標記上：把「滑到標記中心」轉給 canvas，當成滑到那一年。
   * 不能直接在這裡叫出提示框：canvas 同時收到 mouseout，Chart.js 在下一個畫面才處理（每種事件各自節流），
   * 會把剛叫出的提示框清掉。轉一個 mousemove 給它，它會先處理 mouseout、再處理這個 mousemove。
   */
  const forwardHover = (button: HTMLButtonElement) => {
    const rect = button.getBoundingClientRect();
    canvasRef.current?.dispatchEvent(
      new MouseEvent("mousemove", { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, bubbles: true }),
    );
  };

  const hideTip = () => {
    const chart = chartRef.current;
    if (chart && tip) activateIndex(chart, null);
    setTip(null);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const chart = chartRef.current;
    if (!chart || count === 0) return;
    const current = tip?.index;
    let next: number | null;
    switch (event.key) {
      // slider 的慣例：→ ↑ 往後一年、← ↓ 往前一年
      case "ArrowRight":
      case "ArrowUp":
        next = current === undefined ? 0 : Math.min(count - 1, current + 1);
        break;
      case "ArrowLeft":
      case "ArrowDown":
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
    // 換年份後 Chart.js 送出提示框（setTip），選年份框的 aria-valuetext 跟著換成那一年的數字，閱讀器直接唸
    activateIndex(chart, next);
    if (next === null) setTip(null);
  };

  const pct = tip && tip.width > 0 ? Math.min(100, Math.max(0, (tip.x / tip.width) * 100)) : 0;
  const wrapColumns = new Set(model.table.wrapColumns ?? []);

  return (
    <div className="chart-figure">
      {/* 白話摘要：選年份框的 aria-describedby 指到這裡（hidden 也算得到說明，瀏覽模式不會另外再唸一次） */}
      <p id={summaryId} hidden>
        {`${model.summary}。每一年的數字，可以按上面的「用表格看」。`}
      </p>
      <div className={`chart-frame ${heightClass}`}>
        {/* 選年份的框：Chart.js 依 canvas 的上一層決定大小，所以它撐滿圖框（.chart-slider）。
            點一下圖也會把焦點移到這裡；按 Tab 走開、手指點到別的地方（onBlur）就收起提示框 */}
        <div
          className="chart-slider"
          role="slider"
          tabIndex={0}
          aria-label={`${model.name}：選年份看數字`}
          aria-valuemin={firstYear}
          aria-valuemax={lastYear}
          aria-valuenow={tip ? (model.years[tip.index] ?? firstYear) : firstYear}
          aria-valuetext={content ? tooltipText(content) : "還沒選年份"}
          aria-describedby={`${summaryId} ${hintId}`}
          onKeyDown={onKeyDown}
          onBlur={hideTip}
        >
          <canvas ref={canvasRef} className="chart-canvas" aria-hidden="true" />
        </div>
        {markerButtons.map((button) => {
          const first = button.markers[0];
          return (
            <button
              key={first.year}
              type="button"
              className="chart-marker"
              data-align={button.align}
              data-below={button.below ? "true" : undefined}
              style={{ left: button.x, top: button.y }}
              aria-label={button.ariaLabel}
              onClick={() => onMarkerClick?.(first)}
              onMouseEnter={(event) => forwardHover(event.currentTarget)}
              // 移回圖上時交給 Chart.js 換年份；移到圖外面就收起
              onMouseLeave={(event) => {
                if (event.relatedTarget !== canvasRef.current) hideTip();
              }}
            >
              <span className="chart-marker-dot" aria-hidden="true" />
              {button.label && (
                <span className="chart-marker-label" aria-hidden="true">
                  {button.label}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {tip && content && (
        // 螢幕閱讀器聽選年份框的 aria-valuetext（同一份數字），這裡不重複唸。
        // 放在圖框外面（不是 .chart-frame 裡）：窄螢幕時它是一般的區塊，排在圖框下方；大螢幕時以外層 .chart-figure 定位，疊在圖的上方。
        <div
          className="chart-tooltip no-print"
          aria-hidden="true"
          style={{ "--tip-left": `${tip.x}px`, "--tip-shift": `-${pct}%` } as CSSProperties}
        >
          <p className="chart-tooltip-title">{content.title}</p>
          <dl>
            {content.items.map((item, i) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                {/* 金額整個放在同一行；只有文字欄（事件名稱）可以換行 */}
                <dd data-wrap={wrapColumns.has(i) ? "true" : undefined}>{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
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
      <p id={hintId} className="chart-hint no-print">
        點一下圖上任何一年，就會顯示那一年的數字。用鍵盤時，先移到圖上，再按 ← → 鍵換年份。{extraHint ?? ""}
      </p>
    </div>
  );
}
