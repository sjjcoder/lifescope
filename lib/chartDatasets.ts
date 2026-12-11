// 每張圖的線怎麼畫：把 lib/chartData.ts 的 model 轉成 Chart.js 的線（datasets）。
// components/charts/*.tsx 把這裡的函式交給 ChartCanvas；ChartCanvas 用函式本身判斷要不要重畫，所以都是模組層級的函式。
//
// 放在純 TS 模組、不放在元件裡的原因：.tsx 在 node --test 載入不了（type stripping 不處理 JSX），寫在元件裡就沒辦法測。
// 曾經的問題：扇形圖的色帶靠 fill 的 target（填到第幾條線）指到「第 2 條線」，這個數字只寫在 FanChart.tsx，沒有任何測試。
// 改成 3 時內圈色帶會從「比一般好一些」一路填到「運氣好」那條線，畫面上的範圍就錯了，測試照樣全過。
// 現在 tests/charts.test.ts 驗證每條色帶都填到它該填的那條線。
//
// 只用可抹除的 TypeScript 語法，匯入路徑帶 .ts（Node 測試直接執行）；chart.js 只匯入型別。

import type { ChartDataset, ScriptableContext } from "chart.js";
import type { ChartModelBase, CompareModel, FanModel, GoalModel, ProjectionModel } from "./chartData.ts";
import { CHART_AREA_ALPHA, CHART_COLORS, withAlpha, type ChartColorKey, type ChartColors } from "./chartTheme.ts";

export type LineDataset = ChartDataset<"line", Array<number | null>>;

/** 把 model 轉成 Chart.js 的線。必須是模組層級的函式（每次 render 都是同一個），ChartCanvas 才不會白白重畫 */
export type DatasetBuilder<M extends ChartModelBase> = (model: M, colors: ChartColors) => LineDataset[];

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

/**
 * 資產成長曲線（components/charts/ProjectionChart.tsx）。陣列前面的線畫在上面：
 * 帳面淨資產（青綠，面積）在最上層，投入本金的面積在它下面；兩塊面積都先畫，所有線都畫在面積上面。
 * 「投資帳戶總市值」那條線與「換算成今天的購買力」畫成虛線，看的是 model.hasLoan——和表格的兩欄同一個值。
 */
export function projectionDatasets(model: ProjectionModel, colors: ChartColors): LineDataset[] {
  const sets: LineDataset[] = [
    lineDataset("帳面淨資產", model.assets, colors.primary, colors, {
      width: 3,
      fill: { target: "origin" },
      background: verticalGradient(colors.primary, CHART_AREA_ALPHA.assets, "primary"),
    }),
    // 這條線會被上面「帳面淨資產」的青綠漸層蓋過去；--text-muted 在漸層上不到 3:1，用 --text-secondary
    lineDataset("投入本金", model.invested, colors.invested, colors, {
      width: 2,
      fill: { target: "origin" },
      background: verticalGradient(colors.invested, CHART_AREA_ALPHA.invested, "invested"),
    }),
    lineDataset("換算成今天的購買力", model.realAssets, colors.amber, colors, { width: 3, dash: model.hasLoan ? [5, 5] : [] }),
  ];
  if (model.portfolio) sets.push(lineDataset("投資帳戶總市值", model.portfolio, colors.secondary, colors, { width: 3 }));
  return sets;
}

/**
 * 1,000 種未來的資產走勢（components/charts/FanChart.tsx）。陣列前面的線畫在上面；色帶全部先畫（外圈在下、內圈在上），線畫在色帶上面。
 * fill 的 target 是「這條線填到第幾條線」（陣列的位置），改了線的順序就要跟著改，tests/charts.test.ts 會檢查。
 * - 外圈 P10–P90：用次要色與內圈區分，避免兩層同色只差透明度難以辨認。邊線不加透明度
 *   （半透明的邊線在淺色卡片上只有 2.4:1，scripts/check-contrast.mjs 的圖表線條要 ≥ 3:1）。
 * - 內圈 P25–P75：邊線一側是外圈色帶、一側是兩層色帶，用和中位線同色的 --chart-median，但畫成細點線，和 3px 實線的中位線分得開。
 * - 中位線 P50：用 --chart-median（深色主題比 --accent-primary 亮，在色帶上才看得清楚）。
 * 色帶的顏色與透明度在 globals.css（--chart-band-outer／inner），淺色主題另有一組。
 */
export function fanDatasets(model: FanModel, colors: ChartColors): LineDataset[] {
  return [
    lineDataset("一般情況（中位數）", model.p50, colors.median, colors, { width: 3 }),
    // 1 → 2：比一般好一些 ～ 比一般差一些（內圈）
    lineDataset("比一般好一些", model.p75, colors.median, colors, {
      width: 1.5,
      dash: [2, 3],
      fill: { target: 2 },
      background: colors.bandInner,
      hoverPoint: false,
    }),
    lineDataset("比一般差一些", model.p25, colors.median, colors, { width: 1.5, dash: [2, 3], hoverPoint: false }),
    // 3 → 4：運氣好 ～ 運氣差（外圈）
    lineDataset("運氣好（最好一成）", model.p90, colors.secondary, colors, {
      width: 1,
      dash: [4, 3],
      fill: { target: 4 },
      background: colors.bandOuter,
      hoverPoint: false,
    }),
    lineDataset("運氣差（最差一成）", model.p10, colors.secondary, colors, { width: 1, dash: [4, 3], hoverPoint: false }),
  ];
}

/** 租屋和買房（components/charts/CompareChart.tsx）。陣列前面的線畫在上面：租屋（青綠）在買房（藍）上面，和 Recharts 版相同 */
export function compareDatasets(model: CompareModel, colors: ChartColors): LineDataset[] {
  return [
    lineDataset("租屋的淨資產", model.rent, colors.primary, colors, { width: 3 }),
    lineDataset("買房的淨資產", model.buy, colors.secondary, colors, { width: 3 }),
  ];
}

/** 目標回推（components/charts/GoalComparisonChart.tsx）。要達成目標的步調（青綠）在照目前步調（灰）上面，和 Recharts 版相同 */
export function goalDatasets(model: GoalModel, colors: ChartColors): LineDataset[] {
  return [
    lineDataset("要達成目標的步調", model.required, colors.primary, colors, { width: 3 }),
    lineDataset("照目前步調", model.current, colors.muted, colors, { width: 3 }),
  ];
}
