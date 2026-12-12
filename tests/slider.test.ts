// lib/slider.ts：原生滑桿實際停的位置（金額滑桿的 aria-valuetext 用它）。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { MAX_MONEY_INPUT } from "../lib/money.ts";
import { expandedSliderMax, initialSliderMax, snapToRange } from "../lib/slider.ts";

// 曾經的問題：只有輸入框夾了金額上限；載入劇本帶進來的 1.5e308 讓滑桿上限 Math.ceil(v × 1.5) 變成 Infinity。
describe("expandedSliderMax (how far the slider grows when a value is above its max)", () => {
  test("ordinary values grow the slider to 1.5 times the value", () => {
    assert.equal(expandedSliderMax(2_000_000), 3_000_000);
    assert.equal(expandedSliderMax(101), 152);
  });

  // 以前放大到 MAX_MONEY_INPUT 的 1.5 倍（1,500 兆），拉滑桿就能超過數字框的上限；現在最多到上限本身
  test("huge or infinite values never make the slider max Infinity, nor larger than the money cap", () => {
    for (const value of [1.5e308, Number.MAX_VALUE, 3e16, Number.POSITIVE_INFINITY, Number.NaN]) {
      const max = expandedSliderMax(value);
      assert.ok(Number.isFinite(max), String(value));
      assert.equal(max, MAX_MONEY_INPUT, String(value));
    }
    assert.equal(expandedSliderMax(MAX_MONEY_INPUT), MAX_MONEY_INPUT);
    assert.equal(expandedSliderMax(MAX_MONEY_INPUT * 0.8), MAX_MONEY_INPUT, "0.8 × 1.5 = 1.2 倍，夾回上限");
  });

  // 曾經的問題：放大時不看欄位自己的上限。投資報酬率打到上限 20%，滑桿放大到 30%，拉到底就是 30%，超過數字框能打的值。
  test("the slider never grows past the field's own hard max", () => {
    assert.equal(expandedSliderMax(18, 20), 20, "18 × 1.5 = 27，但上限是 20");
    assert.equal(expandedSliderMax(12, 20), 18, "沒碰到上限時照舊放大 1.5 倍");
    assert.equal(expandedSliderMax(70, 80), 80);
    for (const value of [1e9, Number.POSITIVE_INFINITY, Number.NaN]) assert.equal(expandedSliderMax(value, 16), 16, String(value));
    assert.equal(expandedSliderMax(5, Number.NaN), 8, "上限不是數字時退回金額上限");
  });
});

// 曾經的問題：滑桿第一次出現時上限一律是 max，只有之後「值改變」才放大。數字框打了 75 年（滑桿最大 50）後切到別的分頁再切回來，
// 滑桿重新出現、值沒變，上限停在 50：數字框寫 75，滑桿卡在右端。
describe("initialSliderMax (the slider's max when it first appears)", () => {
  test("a value above the slider's max grows it right away, within the hard max", () => {
    assert.equal(initialSliderMax(75, 50, 80), 80, "75 × 1.5 超過上限 80，放大到 80");
    assert.equal(initialSliderMax(60, 50, 100), 90);
    assert.equal(initialSliderMax(30_000_000, 1_000_000, 1e15), 45_000_000);
  });

  test("a value inside the slider's range keeps the slider's own max", () => {
    assert.equal(initialSliderMax(30, 50, 80), 50);
    assert.equal(initialSliderMax(50, 50, 80), 50);
    assert.equal(initialSliderMax(-3, 10, 20), 10);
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
