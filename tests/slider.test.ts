// lib/slider.ts：原生滑桿實際停的位置（金額滑桿的 aria-valuetext 用它）。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { snapToRange } from "../lib/slider.ts";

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
});
