// 金額的白話讀法：把 12500000 讀成「1,250 萬元」，讓長輩一眼看出有沒有多打或少打一個 0。
//
// 純函式、不碰 DOM：tests/money.test.ts 直接用 `node --test` 驗證。
// 只用可抹除的 TypeScript 語法，匯入路徑帶 .ts（與 lib/mcSummary.ts 相同的理由）。

import { groupThousands } from "./mcSummary.ts";

/**
 * 金額輸入框能打的最大金額：1,000 兆元（10^15）。沒有上限的框（滑桿旁的數字框、人生事件的金額）都夾在這裡。
 * 曾經的問題：數字框沒有上限，打 1.5e308 時滑桿放大後的上限 Math.ceil(v × 1.5) 變成 Infinity；金額超過 2^53（約 9 千兆）
 * 以後白話讀數的最後幾位也不再精確。10^15 遠大於任何個人財務會用到的金額，又在 2^53 以內，讀數保證一個字都不差。
 */
export const MAX_MONEY_INPUT = 1e15;

/** 把輸入的金額夾在 ±MAX_MONEY_INPUT 之間；不是數字當成 0，正負無限大夾到上下限。 */
export function clampMoneyInput(amount: number): number {
  if (Number.isNaN(amount)) return 0;
  return Math.min(MAX_MONEY_INPUT, Math.max(-MAX_MONEY_INPUT, amount));
}

const UNITS: ReadonlyArray<{ value: number; name: string }> = [
  { value: 1e12, name: "兆" },
  { value: 1e8, name: "億" },
  { value: 1e4, name: "萬" },
];

/** 把整數拆成「X 兆 Y 億 Z 萬 W」：每一段 0～9,999，加千分位；是 0 的段落省略。不含正負號與單位「元」。 */
function splitChineseUnits(abs: number): string[] {
  const parts: string[] = [];
  let rest = abs;
  for (const unit of UNITS) {
    const count = Math.floor(rest / unit.value);
    if (count > 0) {
      parts.push(`${groupThousands(count)} ${unit.name}`);
      rest -= count * unit.value;
    }
  }
  if (rest > 0) parts.push(groupThousands(rest));
  return parts;
}

/**
 * 輸入框下方的即時讀數（不含前面的「=」）：
 * - 12,500,000 → 「1,250 萬元」
 * - 15,000 → 「1 萬 5,000 元」、1,500 → 「1,500 元」、0 → 「0 元」
 * - 123,456,789 → 「1 億 2,345 萬 6,789 元」
 * - 負數前面加「負」：-800,000 → 「負 80 萬元」
 * 金額四捨五入到元。不是有限數字時回傳 null（例如還在打字、打了不是數字的字）。
 */
export function formatMoneyReading(amount: number): string | null {
  if (!Number.isFinite(amount)) return null;
  // 先對絕對值四捨五入再補正負號：Math.round(-0.5) 是 -0，正負兩邊的半元才會一致（-9,999.5 → 負 1 萬元）
  const absRounded = Math.round(Math.abs(amount));
  if (absRounded === 0) return "0 元";
  const sign = amount < 0 ? "負 " : "";
  const parts = splitChineseUnits(absRounded);
  // 最後一段是「萬／億／兆」時，「元」直接接在後面（1,250 萬元）；最後一段是個位數的元時中間留空格（1 萬 5,000 元）
  const last = parts[parts.length - 1];
  const endsWithUnit = /[萬億兆]$/.test(last);
  return `${sign}${parts.join(" ")}${endsWithUnit ? "元" : " 元"}`;
}

/**
 * 表格裡的金額，以「萬」為單位（圖表的 Y 軸也是萬）：
 * - 1 萬以上：四捨五入到整數萬，1 億以上拆成「億＋萬」：12,345,678 → 「1,235 萬」、123,456,789 → 「1 億 2,346 萬」
 * - 不到 1 萬：留一位小數的萬，去掉多餘的 .0：5,000 → 「0.5 萬」、0 → 「0 萬」
 * - 負數前面加「負」
 */
export function formatWanCell(amount: number): string {
  if (!Number.isFinite(amount)) return "—";
  const sign = amount < 0 ? "負 " : "";
  const abs = Math.abs(amount);
  if (abs < 1e4) {
    const tenths = Math.round(abs / 1e3) / 10; // 0.1 萬為單位
    if (tenths === 0) return "0 萬";
    if (tenths < 1) return `${sign}${tenths.toFixed(1)} 萬`;
    // 9,950 以上四捨五入後剛好 1 萬，交給下面的整數萬
  }
  const wan = Math.round(abs / 1e4);
  if (wan === 0) return "0 萬";
  const yi = Math.floor(wan / 1e4);
  const restWan = wan - yi * 1e4;
  const parts: string[] = [];
  if (yi > 0) parts.push(`${groupThousands(yi)} 億`);
  if (restWan > 0 || yi === 0) parts.push(`${groupThousands(restWan)} 萬`);
  return `${sign}${parts.join(" ")}`;
}
