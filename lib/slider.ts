// 原生滑桿（<input type="range">）實際停的位置。
//
// 數字框可以打任何金額（例如 12,500），但滑桿只能停在 min + n × step（step 5,000 時是 10,000、15,000…），
// 瀏覽器會自動把值對齊過去。螢幕閱讀器唸的 aria-valuetext 要和滑桿真正的位置一致，所以用這裡算出同一個值。
// 純函式、只用可抹除的 TypeScript 語法：tests/slider.test.ts 直接用 `node --test` 驗證。

/** step 的小數位數（0.1 → 1），用來消掉 0.1 + 0.2 這類浮點誤差 */
function decimalsOf(n: number): number {
  const text = String(n);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

/**
 * 照 HTML 規格算滑桿的值：先夾在 [min, max]，再對齊到最近的 min + n × step；
 * 剛好在兩格中間時取大的那格；max 不在格點上時，超過 max 的那格往下退一格。
 */
export function snapToRange(value: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(value) || max < min) return min;
  let v = Math.min(Math.max(value, min), max);
  if (step > 0) {
    v = min + Math.round((v - min) / step) * step;
    if (v > max) v -= step;
    if (v < min) v = min;
  }
  const decimals = Math.max(decimalsOf(step), decimalsOf(min));
  return Number(v.toFixed(decimals));
}
