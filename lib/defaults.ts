// 試算頁一打開時的預設數字（app/simulator/page.tsx 的初始 state），也是載入劇本時「缺欄位就用什麼」的依據。
//
// 放在純 TS 模組（不是頁面裡）的原因：lib/scenarios.ts 的 toLoaded*() 要用同一份預設值補齊舊劇本，
// tests/scenarios.test.ts 也要直接 import 它驗證。只用可抹除的 TypeScript 語法，`node --test` 可以直接載入。
// 整份凍結：頁面拿它當初始值時一律先複製（見 page.tsx），誰不小心直接改它會立刻出錯，而不是悄悄改到預設值。

import type { BasicParams, HousingParams, MCParams } from "./calculator.ts";

export const DEFAULT_BASIC_PARAMS: Readonly<BasicParams> = Object.freeze({
  currentAssets: 500000,
  monthlyIncome: 50000,
  monthlyExpense: 30000,
  monthlyInvestment: 15000,
  annualReturn: 7,
  investmentYears: 30,
  inflationRate: 2,
  salaryGrowthRate: 3,
  leverageAmount: 0,
  leverageRate: 2.5,
  leverageYears: 7,
  leverageRecurYears: 0,
  isEventsEnabled: false,
  customEvents: Object.freeze([]) as unknown as BasicParams["customEvents"],
  frictionRate: 0.3,
  isInsuranceEnabled: false,
  insurancePremium: 1500,
  isBankerEnabled: false,
});

export const DEFAULT_HOUSING_PARAMS: Readonly<HousingParams> = Object.freeze({
  initialCapital: 5000000,
  housePrice: 15000000,
  downPaymentPercent: 20,
  loanRate: 2.1,
  loanYears: 30,
  monthlyRent: 18000,
  rentIncreaseRate: 2,
  investReturn: 7,
  maintenanceRate: 1,
  houseAppreciationRate: 2,
  yearsToCompare: 50,
  graceYears: 0,
});

/**
 * 1,000 種未來試算的預設設定。頁面的初始 state 與 tests/scenarios.test.ts 共用這一份
 * （曾經是頁面裡的字面值，測試另外抄一份；頁面改了初始值，測試不會發現兩份不一樣）。
 */
export const DEFAULT_MC_PARAMS: Readonly<MCParams> = Object.freeze({
  phase: "accumulation",
  volatility: 15,
  isScenarioEnabled: false,
  scenarioId: "custom",
  blackSwanYear: 5, // 滑桿最小值是 1；若為 0 會讓劇本靜默不生效
  blackSwanDrop: 30,
  isJumpEnabled: false,
  jumpProbability: 5,
  jumpImpact: 20,
  isDynamic: false,
  dynamicRatio: 20,
});

// ---------------------------------------------------------------------------
// 百分比與年數欄位能輸入的範圍（含兩端）。
//
// 同一份範圍有三個地方用：滑桿旁的數字框（SliderInput 的 hardMax）、沒有滑桿的數字框（CompactInput 的 min／max），
// 以及載入劇本（lib/scenarios.ts 的 toLoaded*() 把這些欄位夾進範圍）。滑桿本身的範圍比較窄（常用的區間），
// 數字框可以打到這裡的上限，滑桿會跟著放大，但不會超過上限（lib/slider.ts 的 expandedSliderMax）。
// 金額欄位（元）不在這裡，上限是 lib/money.ts 的 MAX_MONEY_INPUT。
//
// 曾經的問題：滑桿旁的數字框不分欄位，一律用金額上限 1,000 兆當上限；載入劇本也只夾金額，不夾百分比與年數。
// 投資報酬率打 200%，50 年後的淨資產是 3.9e30 元，統計卡與圖表摘要露出「3.884527967770364e+22 億」；
// 比較年數打 50,000，分頁要先算 5 萬列的表格再畫 5 萬個點，整頁卡住。
//
// 上限怎麼訂（下限和原本滑桿、輸入框的最小值一樣，只有信貸利率例外，見下面）：
// - 資產的年報酬（年化報酬率、投資報酬率、房價年漲幅）：20%。和原本「年化報酬率」輸入框的上限相同；
//   長期平均每年 20% 已經遠高於任何大盤指數。
// - 物價類的年增率（通膨率、年調薪幅度、年租金漲幅）：10%。和原本「通膨率」「年調薪幅度」輸入框的上限相同。
// - 費用類（手續費、管理費與稅金，房屋年維護成本）：每年 10%。實際多在 0.1%～3%，10% 留給極端的情況。
// - 借款利率（房貸、信貸）：16%。民法第 205 條：約定利率超過週年 16% 的部分無效。
// - 信貸利率的下限是 0%（零利率借款，例如向家人借、零利率分期）。三個試算引擎（calculator.ts、montecarlo.ts、
//   backend/report/engine.py）都把 0% 當成只還本金。曾經的問題：滑桿從加上借款功能（fc8f6e9）起最小值就是 1，
//   沒有寫理由；夾範圍時，存了 0% 的劇本載入後變成 1%，每月還款與期末資產都和存檔時不一樣。
// - 貸款年限（房貸、信貸）：40 年。目前最長的房貸是 40 年。
// - 頭期款成數：最多 100%（全額付現、不貸款）。
// - 寬限期：10 年（原本滑桿的最大值；試算另外限制在貸款年限的前一年，見 calculator.ts 的 effectiveGraceYears）。
// - 比較年數、預計達成年限：80 年，涵蓋 20 歲算到 100 歲。80 年的表格與圖一下子就算完（5 萬年時整頁卡住）。
// - 計畫年數：維持原本輸入框的 50 年；第一次大跌在第幾年最多也到 50（畫面上另外限制在計畫年數以內）。
// - 每幾年借回原額：50 年（超過計畫年數就等於不續借）。
// - 1,000 種未來試算的比例（每年漲跌幅度、那一年跌多少、每年發生的機率、每次跌多少、那一年少花幾 %）：100%。
//   超過 100% 沒有意義，試算引擎（lib/montecarlo.ts）本來也夾在 0～100。

/** 一個欄位能輸入的範圍（含兩端） */
export interface FieldRange {
  readonly min: number;
  readonly max: number;
}

function range(min: number, max: number): FieldRange {
  return Object.freeze({ min, max });
}

export const BASIC_FIELD_RANGES = Object.freeze({
  annualReturn: range(0, 20),
  investmentYears: range(1, 50),
  inflationRate: range(0, 10),
  salaryGrowthRate: range(0, 10),
  leverageRate: range(0, 16),
  leverageYears: range(1, 40),
  leverageRecurYears: range(0, 50),
  frictionRate: range(0, 10),
}) satisfies Readonly<Partial<Record<keyof BasicParams, FieldRange>>>;

export const HOUSING_FIELD_RANGES = Object.freeze({
  downPaymentPercent: range(10, 100),
  loanRate: range(1, 16),
  loanYears: range(10, 40),
  rentIncreaseRate: range(0, 10),
  investReturn: range(0, 20),
  maintenanceRate: range(0, 10),
  houseAppreciationRate: range(-5, 20),
  yearsToCompare: range(5, 80),
  graceYears: range(0, 10),
}) satisfies Readonly<Partial<Record<keyof HousingParams, FieldRange>>>;

export const MC_FIELD_RANGES = Object.freeze({
  volatility: range(0, 100),
  blackSwanYear: range(1, BASIC_FIELD_RANGES.investmentYears.max),
  blackSwanDrop: range(10, 100),
  jumpProbability: range(1, 100),
  jumpImpact: range(5, 100),
  dynamicRatio: range(5, 100),
}) satisfies Readonly<Partial<Record<keyof MCParams, FieldRange>>>;

/** 目標回推（不存進劇本，只有輸入框用） */
export const GOAL_FIELD_RANGES = Object.freeze({
  targetYears: range(1, 80),
});

/**
 * 人生事件：發生在第幾年（1 到計畫年數的上限）、收入中斷持續幾年（1～10，和事件設定的「持續」輸入框一樣）。
 * 曾經的問題：載入劇本時只檢查是不是數字。第 0 年的事件，試算不會計入（第 0 年是現在），表格與提示框卻寫
 * 「現在（第 0 年）買車：合計 0 元」還畫了標記；持續 50 年的收入中斷，輸入框顯示超過上限 10 的數字。
 * 事件的年份輸入框也沒有上限，打 1e400 會存成 Infinity。
 */
export const EVENT_FIELD_RANGES = Object.freeze({
  year: range(1, BASIC_FIELD_RANGES.investmentYears.max),
  duration: range(1, 10),
});

/** 人生階段：每一段到第幾年結束（1～50，和人生階段的輸入框一樣） */
export const LIFE_STAGE_RANGES = Object.freeze({
  endYear: range(1, 50),
});

/**
 * 把數字夾進範圍；不是數字（NaN）時回傳 fallback。正負無限大夾到上下限（輸入框打 1e400 時是 Infinity）。
 * 載入劇本時，型別不對的欄位已經先換成預設值，這裡只是保險。
 */
export function clampToRange(value: number, { min, max }: FieldRange, fallback = min): number {
  if (Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** 頁面初始 state 用：每次都是新的物件與新的事件陣列，不和凍結的預設值共用 */
export function newDefaultBasicParams(): BasicParams {
  return { ...DEFAULT_BASIC_PARAMS, customEvents: [] };
}

export function newDefaultHousingParams(): HousingParams {
  return { ...DEFAULT_HOUSING_PARAMS };
}

export function newDefaultMcParams(): MCParams {
  return { ...DEFAULT_MC_PARAMS };
}
