// 「1,000 種未來試算」結果的白話摘要（Scope 易讀標準 v1 §3：數字旁邊附一句白話解讀）。
//
// 純函式、不碰 DOM：tests/mcSummary.test.ts 直接用 `node --test` 驗證。
// 只用可抹除的 TypeScript 語法，匯入路徑帶 .ts（與 lib/montecarlo.ts 相同的理由）。

import { formatTWD } from "./calculator.ts";

/**
 * 介面文字承諾的情況數（「1,000 種未來試算」）。必須等於 lib/montecarlo.ts 的 DEFAULT_NUM_SIMULATIONS，
 * 由 tests/mcSummary.test.ts 檢查。另外定義一份是為了讓頁面主程式不必載入整個引擎（引擎只在 Worker 裡跑）。
 */
export const MC_PATHS_SHOWN = 1000;

export interface MCSummaryInput {
  /** 錢沒有提早用完的比例（0–100），引擎已四捨五入到小數 2 位 */
  successRate: number;
  /** 這次試算了幾種情況（網站固定 1,000） */
  numSimulations: number;
  /** 試算年數（取結果最後一年，不取畫面上可能已改過的參數） */
  years: number;
  /** 按下試算時選的階段 */
  phase: "accumulation" | "decumulation";
  /** 最後一年「一般情況」（P50）的淨資產 */
  medianEnding: number;
  /** 最後一年「運氣差」（P10，最差一成）的淨資產 */
  badLuckEnding: number;
}

export interface MCSummary {
  /** 錢夠用（沒有提早用完）的情況有幾種 */
  okCount: number;
  /** 主句：幾種情況中有幾種錢夠用 */
  headline: string;
  /** 補一句：一般情況與運氣差時最後大約剩多少 */
  detail: string;
}

/** 千分位（不依賴瀏覽器語系設定，Node 測試與瀏覽器輸出一致） */
export function groupThousands(n: number): string {
  const sign = n < 0 ? "-" : "";
  return sign + String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 金額加上單位：formatTWD 在 1 萬以下只回數字，這裡補「元」 */
export function formatMoney(amount: number): string {
  const text = formatTWD(amount);
  return Math.abs(amount) >= 1e4 ? text : `${text} 元`;
}

/** 「約有 X」／「錢已經用完」／「還欠約 X」：淨資產可能是 0 或負數（帳戶歸零但貸款還沒還完） */
function describeNetWorth(amount: number): string {
  if (Math.abs(amount) < 0.5) return "錢已經用完";
  if (amount < 0) return `還欠約 ${formatMoney(-amount)}`;
  return `約有 ${formatMoney(amount)}`;
}

export function summarizeMonteCarlo(input: MCSummaryInput): MCSummary {
  const n = Math.max(1, Math.round(input.numSimulations));
  const rate = Number.isFinite(input.successRate) ? Math.min(100, Math.max(0, input.successRate)) : 0;
  // successRate 由 (n - 出事的路徑數) / n 算出、只四捨五入到小數 2 位，n = 1,000 時乘回去就是整數
  const okCount = Math.min(n, Math.max(0, Math.round((rate / 100) * n)));
  const total = groupThousands(n);
  const ok = groupThousands(okCount);
  const years = Math.max(0, Math.round(input.years));

  // 存錢期沒有每月提領，「錢不夠用」只會來自貸款或保費把帳戶扣到 0，所以換個說法
  const isSaving = input.phase === "accumulation";
  let headline: string;
  if (okCount === n) {
    headline = isSaving
      ? `${total} 種情況中，每一種在這 ${years} 年裡帳戶都沒有歸零。`
      : `${total} 種情況中，每一種在這 ${years} 年裡錢都夠用。`;
  } else if (okCount === 0) {
    headline = isSaving
      ? `${total} 種情況中，每一種都在這 ${years} 年裡帳戶歸零過。`
      : `${total} 種情況中，沒有一種能讓錢撐滿 ${years} 年。`;
  } else {
    headline = isSaving
      ? `${total} 種情況中，有 ${ok} 種在這 ${years} 年裡帳戶都沒有歸零。`
      : `${total} 種情況中，有 ${ok} 種在這 ${years} 年裡錢都夠用。`;
  }

  const detail =
    `運氣一般時，第 ${years} 年${describeNetWorth(input.medianEnding)}。` +
    `運氣差時（最差一成），${describeNetWorth(input.badLuckEnding)}。`;

  return { okCount, headline, detail };
}
