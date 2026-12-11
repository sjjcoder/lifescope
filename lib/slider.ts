// 原生滑桿（<input type="range">）實際停的位置。
//
// 數字框可以打任何金額（例如 12,500），但滑桿只能停在 min + n × step（step 5,000 時是 10,000、15,000…），
// 瀏覽器會自動把值對齊過去。螢幕閱讀器唸的 aria-valuetext 要和滑桿真正的位置一致，所以用這裡算出同一個值。
// 純函式、只用可抹除的 TypeScript 語法：tests/slider.test.ts 直接用 `node --test` 驗證。

import { MAX_MONEY_INPUT } from "./money.ts";

/**
 * 值超過滑桿目前的上限時，滑桿要放大到多少：值的 1.5 倍，但不超過這個欄位的硬上限 hardMax
 * （數字框能打的最大值；金額是 MAX_MONEY_INPUT，百分比與年數見 lib/defaults.ts 的範圍表）。
 * 曾經的問題：只有輸入框夾了上限，載入劇本、其他頁籤帶進來的值沒有；1.5e308 × 1.5 變成 Infinity，滑桿上限跟著壞掉。
 * 曾經的問題：放大成值的 1.5 倍、不看欄位上限。投資報酬率打到上限 20% 時滑桿放大到 30%，拉滑桿就超過數字框的上限。
 * 輸入框、＋ 按鈕、外部帶進來的值都走這裡，不管值從哪裡來，上限都是有限數，也不會超過 hardMax。
 */
export function expandedSliderMax(value: number, hardMax: number = MAX_MONEY_INPUT): number {
  const limit = Number.isFinite(hardMax) ? hardMax : MAX_MONEY_INPUT;
  const capped = Number.isFinite(value) ? Math.min(value, limit) : limit;
  return Math.min(limit, Math.ceil(capped * 1.5));
}

/**
 * 滑桿第一次出現時的上限：值沒超過滑桿的最大值就是 max，超過就照 expandedSliderMax 放大。
 * 曾經的問題：一開始一律用 max，之後只有「值改變」時才放大。比較年數在數字框打 75（滑桿最大 50）後切到別的分頁再切回來，
 * 或先載入劇本再打開那個分頁，滑桿重新出現時值沒有改變，上限停在 50：數字框寫 75，滑桿卻卡在右端的 50。
 */
export function initialSliderMax(value: number, max: number, hardMax: number = MAX_MONEY_INPUT): number {
  return value > max ? expandedSliderMax(value, hardMax) : max;
}

/** step 的小數位數（0.1 → 1），用來消掉 0.1 + 0.2 這類浮點誤差 */
function decimalsOf(n: number): number {
  const text = String(n);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

/** 浮點誤差的容許量（以「格數」計）：0.15 / 0.1 算出 1.4999999999999998，仍要當成剛好在兩格中間 */
const GRID_EPSILON = 1e-9;

/**
 * 照 HTML 規格算滑桿的值：先夾在 [min, max]，再對齊到最近的 min + n × step；
 * 剛好在兩格中間時取大的那格；max 不在格點上時，超過 max 的那格往下退一格。
 * 屬性無效時也照規格：min 不是有限數用 0、max 不是有限數用 100、max 比 min 小就等於 min、step 不是正的有限數用 1。
 *
 * 曾經的問題：直接拿浮點數比大小與四捨五入。0 + 3 × 0.1 = 0.30000000000000004 被當成超過 max 0.3，退回 0.2；
 * 0.15 / 0.1 = 1.4999999999999998，兩格正中間被捨到下面那格。現在比較時都留 GRID_EPSILON 的容許量。
 */
export function snapToRange(value: number, min: number, max: number, step: number): number {
  const lo = Number.isFinite(min) ? min : 0;
  const hi = Math.max(Number.isFinite(max) ? max : 100, lo);
  if (!Number.isFinite(value)) return lo;
  const s = Number.isFinite(step) && step > 0 ? step : 1;
  let v = Math.min(Math.max(value, lo), hi);
  v = lo + Math.round((v - lo) / s + GRID_EPSILON) * s;
  if (v - hi > s * GRID_EPSILON) v -= s;
  if (v < lo) v = lo;
  const decimals = Math.max(decimalsOf(s), decimalsOf(lo));
  return Number(v.toFixed(decimals));
}
