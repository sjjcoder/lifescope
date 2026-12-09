// lib/slider.ts：原生滑桿實際停的位置（金額滑桿的 aria-valuetext 用它）。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { MAX_MONEY_INPUT } from "../lib/money.ts";
import { expandedSliderMax, snapToRange } from "../lib/slider.ts";

// 曾經的問題：只有輸入框夾了金額上限；載入劇本帶進來的 1.5e308 讓滑桿上限 Math.ceil(v × 1.5) 變成 Infinity。
describe("expandedSliderMax (how far the slider grows when a value is above its max)", () => {
  test("ordinary values grow the slider to 1.5 times the value", () => {
    assert.equal(expandedSliderMax(2_000_000), 3_000_000);
    assert.equal(expandedSliderMax(101), 152);
  });

  test("huge or infinite values never make the slider max Infinity", () => {
    for (const value of [1.5e308, Number.MAX_VALUE, 3e16, Number.POSITIVE_INFINITY, Number.NaN]) {
      const max = expandedSliderMax(value);
      assert.ok(Number.isFinite(max), String(value));
      assert.equal(max, MAX_MONEY_INPUT * 1.5, String(value));
    }
    assert.equal(expandedSliderMax(MAX_MONEY_INPUT), MAX_MONEY_INPUT * 1.5);
  });
});

describe("snapToRange (where a native range input actually sits)", () => {
  test("values on the grid stay as they are", () => {
    assert.equal(snapToRange(15_000, 0, 100_000, 5_000), 15_000);
    assert.equal(snapToRange(0, 0, 100_000, 5_000), 0);
  });

  test("off-grid values snap to the nearest step; a tie goes up", () => {
    assert.equal(snapToRange(12_500, 0, 100_000, 5_000), 15_000);
    assert.equal(snapToRange(12_499, 0, 100_000, 5_000), 10_000);
    assert.equal(snapToRange(1_234, 0, 20_000, 500), 1_000);
  });

  test("values outside the range are clamped first", () => {
    assert.equal(snapToRange(-3_000, 0, 100_000, 5_000), 0);
    assert.equal(snapToRange(250_000, 0, 100_000, 5_000), 100_000);
  });

  test("when max is off the grid, the value never goes above max", () => {
    assert.equal(snapToRange(99_000, 0, 98_000, 5_000), 95_000);
  });

  test("the grid starts at min", () => {
    assert.equal(snapToRange(1_700, 1_000, 10_000, 500), 1_500);
  });

  test("decimal steps do not leave floating-point noise", () => {
    assert.equal(snapToRange(0.3, 0, 3, 0.1), 0.3);
    assert.equal(snapToRange(0.26, 0, 3, 0.1), 0.3);
  });

  test("not a number falls back to min", () => {
    assert.equal(snapToRange(Number.NaN, 0, 100, 5), 0);
  });

  // 曾經的問題：直接拿浮點數比較。0 + 3 × 0.1 = 0.30000000000000004 被當成超過 max 0.3，退回 0.2；
  // 0.15 / 0.1 = 1.4999999999999998，兩格正中間被捨到下面那格（規格是取大的那格）。
  test("floating-point noise does not push the value off max or below a tie", () => {
    assert.equal(snapToRange(0.3, 0, 0.3, 0.1), 0.3);
    assert.equal(snapToRange(0.15, 0, 3, 0.1), 0.2);
    assert.equal(snapToRange(1.15, 1, 5, 0.1), 1.2);
    // 每一個不在整數上的 max（0.1～6.0）：值就是 max 時，滑桿就停在 max
    for (let tenths = 1; tenths <= 60; tenths++) {
      const max = tenths / 10;
      assert.equal(snapToRange(max, 0, max, 0.1), max, `max ${max}`);
    }
    // 兩格正中間（0.05、0.15…9.95）一律取大的那格
    for (let i = 0; i < 100; i++) {
      const mid = Number((i / 10 + 0.05).toFixed(2));
      assert.equal(snapToRange(mid, 0, 10, 0.1), Number(((i + 1) / 10).toFixed(1)), `mid ${mid}`);
    }
  });

  test("invalid attributes behave like the browser: min 0, max 100, step 1, max below min means min", () => {
    assert.equal(snapToRange(10.4, 0, 100, Number.POSITIVE_INFINITY), 10);
    assert.equal(snapToRange(10.5, 0, 100, 0), 11);
    assert.equal(snapToRange(10.4, 0, 100, -5), 10);
    assert.equal(snapToRange(150, 0, Number.NaN, 1), 100);
    assert.equal(snapToRange(5, Number.NaN, 10, 1), 5);
    assert.equal(snapToRange(5, 8, 3, 1), 8);
    for (const result of [snapToRange(5, Number.NaN, 10, 1), snapToRange(5, 0, Number.NaN, 1), snapToRange(5, 0, 10, Number.NaN)]) {
      assert.ok(Number.isFinite(result));
    }
  });
});
