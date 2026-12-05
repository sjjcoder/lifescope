// lib/money.ts：輸入框下方的「= 1,250 萬元」讀數，與表格裡的「萬」。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { formatMoneyReading, formatWanCell } from "../lib/money.ts";

describe("formatMoneyReading (live readout under money inputs)", () => {
  test("whole 萬 amounts end with 萬元", () => {
    assert.equal(formatMoneyReading(12_500_000), "1,250 萬元");
    assert.equal(formatMoneyReading(10_000), "1 萬元");
    assert.equal(formatMoneyReading(5_000_000), "500 萬元");
  });

  test("amounts with a remainder spell out every part", () => {
    assert.equal(formatMoneyReading(15_000), "1 萬 5,000 元");
    assert.equal(formatMoneyReading(123_456_789), "1 億 2,345 萬 6,789 元");
    assert.equal(formatMoneyReading(100_005_000), "1 億 5,000 元");
  });

  test("億 and 兆", () => {
    assert.equal(formatMoneyReading(150_000_000), "1 億 5,000 萬元");
    assert.equal(formatMoneyReading(100_000_000), "1 億元");
    assert.equal(formatMoneyReading(1_000_000_000_000), "1 兆元");
    assert.equal(formatMoneyReading(12_345_000_000_000), "12 兆 3,450 億元");
  });

  test("small amounts and zero", () => {
    assert.equal(formatMoneyReading(1_500), "1,500 元");
    assert.equal(formatMoneyReading(0), "0 元");
    assert.equal(formatMoneyReading(-0.4), "0 元");
    assert.equal(formatMoneyReading(9_999.6), "1 萬元");
  });

  test("negative amounts start with 負", () => {
    assert.equal(formatMoneyReading(-800_000), "負 80 萬元");
    assert.equal(formatMoneyReading(-15_000), "負 1 萬 5,000 元");
  });

  test("half a yuan rounds the same way on both sides of zero", () => {
    assert.equal(formatMoneyReading(9_999.5), "1 萬元");
    assert.equal(formatMoneyReading(-9_999.5), "負 1 萬元");
    assert.equal(formatMoneyReading(0.5), "1 元");
    assert.equal(formatMoneyReading(-0.5), "負 1 元");
    assert.equal(formatMoneyReading(-0.49), "0 元");
  });

  test("not a finite number returns null (the input shows 請輸入數字)", () => {
    assert.equal(formatMoneyReading(Number.NaN), null);
    assert.equal(formatMoneyReading(Number.POSITIVE_INFINITY), null);
  });
});

describe("formatWanCell (numbers in the chart tables)", () => {
  test("rounds to whole 萬 with thousands separators", () => {
    assert.equal(formatWanCell(12_345_678), "1,235 萬");
    assert.equal(formatWanCell(10_000), "1 萬");
    assert.equal(formatWanCell(9_950), "1 萬");
  });

  test("億 is split out above 1 億", () => {
    assert.equal(formatWanCell(123_456_789), "1 億 2,346 萬");
    assert.equal(formatWanCell(100_000_000), "1 億");
    assert.equal(formatWanCell(1_234_500_000_000), "12,345 億");
  });

  test("under 1 萬 keeps one decimal", () => {
    assert.equal(formatWanCell(5_000), "0.5 萬");
    assert.equal(formatWanCell(1_000), "0.1 萬");
    assert.equal(formatWanCell(400), "0 萬");
    assert.equal(formatWanCell(0), "0 萬");
  });

  test("negative amounts start with 負", () => {
    assert.equal(formatWanCell(-2_500_000), "負 250 萬");
    assert.equal(formatWanCell(-5_000), "負 0.5 萬");
  });

  test("not a finite number shows a dash", () => {
    assert.equal(formatWanCell(Number.NaN), "—");
  });
});
