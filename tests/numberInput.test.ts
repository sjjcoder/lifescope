// lib/numberInput.ts（數字輸入框的格式化與解析）測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { formatNumber, getDecimalPlaces, parseDraftNumber, parseFormattedNumber, roundToDecimals } from "../lib/numberInput.ts";

describe("formatNumber", () => {
  test("thousands separators, and fixed decimals for decimal steps", () => {
    assert.equal(formatNumber(1_234_567), "1,234,567");
    assert.equal(formatNumber(1_234.5, 1), "1,234.5");
    assert.equal(formatNumber(3, 1), "3.0");
    assert.equal(formatNumber(0.3, 1), "0.3");
  });

  // 曾經的問題：舊劇本少了 salaryGrowthRate，「年調薪幅度」（step 0.5）拿到 undefined，
  // 這裡呼叫 undefined.toFixed 丟出 TypeError，整個試算頁崩潰。以後再漏欄位，最多只是框裡空白。
  test("a missing or non-finite value gives an empty box instead of throwing or showing NaN", () => {
    const missing = undefined as unknown as number;
    assert.equal(formatNumber(missing, 1), "");
    assert.equal(formatNumber(missing), "");
    assert.equal(formatNumber(null as unknown as number, 1), "");
    assert.equal(formatNumber(Number.NaN), "");
    assert.equal(formatNumber(Number.NaN, 1), "");
    assert.equal(formatNumber(Number.POSITIVE_INFINITY, 1), "");
  });
});

describe("parsing typed numbers", () => {
  test("commas are ignored; anything that is not a number commits as 0, drafts as NaN", () => {
    assert.equal(parseFormattedNumber("1,234,567"), 1_234_567);
    assert.equal(parseFormattedNumber("abc"), 0);
    assert.equal(parseFormattedNumber("Infinity"), 0);
    assert.ok(Number.isNaN(parseDraftNumber("")));
    assert.equal(parseDraftNumber("12,500"), 12_500);
  });

  test("decimal places follow the step", () => {
    assert.equal(getDecimalPlaces(0.1), 1);
    assert.equal(getDecimalPlaces(0.5), 1);
    assert.equal(getDecimalPlaces(5000), 0);
    assert.equal(roundToDecimals(0.1 + 0.2, 1), 0.3);
    assert.equal(roundToDecimals(2.5, 0), 3);
  });
});
