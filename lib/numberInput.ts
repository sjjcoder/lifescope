// 數字輸入框（components/simulator/SimulatorInputs.tsx）用的格式化與解析。
// 純函式、只用可抹除的 TypeScript 語法：tests/numberInput.test.ts 直接用 `node --test` 驗證。

/**
 * 格式化完整數字（帶千分位）。decimals > 0 時保留該位數的小數（供 step 為小數的欄位，如摩擦損耗 0.1% 使用）。
 * 不是有限數字時回傳空字串（框裡空白），不呼叫 toFixed：曾經的問題是舊劇本少了 salaryGrowthRate，
 * 這裡拿到 undefined、呼叫 undefined.toFixed，整個試算頁崩潰。以後再漏欄位，最多只是框裡空白。
 */
export function formatNumber(num: number, decimals: number = 0): string {
  if (typeof num !== "number" || !Number.isFinite(num)) return "";
  if (decimals <= 0) return Math.round(num).toLocaleString("zh-TW");
  const fixed = Number(num.toFixed(decimals));
  return fixed.toLocaleString("zh-TW", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** 依 step 大小推算應保留的小數位數（0.1 -> 1, 0.5 -> 1, 1 或 5000 -> 0） */
export function getDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || step === 0) return 0;
  const str = step.toString();
  const dotIndex = str.indexOf(".");
  return dotIndex === -1 ? 0 : str.length - dotIndex - 1;
}

/** 依小數位數四捨五入，避免浮點數加減（如 0.1 + 0.2）造成的誤差殘留 */
export function roundToDecimals(value: number, decimals: number): number {
  return decimals > 0 ? Number(value.toFixed(decimals)) : Math.round(value);
}

/** 把使用者輸入的千分位字串轉回數字：先濾掉逗號等格式字元，保留負號與小數點 */
export function parseFormattedNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/** 打字途中的內容轉成數字：空白或不是數字時回傳 NaN（讀數會顯示「請輸入數字」，而不是假裝成 0） */
export function parseDraftNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  return cleaned === "" ? NaN : Number(cleaned);
}
