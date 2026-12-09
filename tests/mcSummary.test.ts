// lib/mcSummary.ts（1,000 種未來試算的白話摘要）測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { MC_PATHS_SHOWN, formatMoney, groupThousands, summarizeMonteCarlo, type MCSummaryInput } from "../lib/mcSummary.ts";
import { DEFAULT_NUM_SIMULATIONS, runSimulation } from "../lib/montecarlo.ts";

test("介面寫的「1,000 種」等於引擎實際跑的路徑數", () => {
  assert.equal(MC_PATHS_SHOWN, DEFAULT_NUM_SIMULATIONS);
});

const BASE: MCSummaryInput = {
  successRate: 82,
  numSimulations: 1000,
  years: 30,
  phase: "decumulation",
  medianEnding: 27_878_033,
  badLuckEnding: 3_200_000,
};

describe("summarizeMonteCarlo", () => {
  test("退休花用期：寫出幾種情況中有幾種錢夠用", () => {
    const s = summarizeMonteCarlo(BASE);
    assert.equal(s.okCount, 820);
    assert.equal(s.headline, "1,000 種情況中，有 820 種在這 30 年裡錢都夠用。");
    // 帳面金額（還沒扣通膨）要寫明；「約」字後面給整數萬、加千分位
    assert.equal(s.detail, "運氣一般時，第 30 年帳面上約有 2,788 萬（還沒扣通膨）。運氣差時（最差一成），約有 320 萬。");
  });

  test("全部夠用、全部不夠用各有自己的說法", () => {
    assert.equal(
      summarizeMonteCarlo({ ...BASE, successRate: 100 }).headline,
      "1,000 種情況中，每一種在這 30 年裡錢都夠用。",
    );
    assert.equal(
      summarizeMonteCarlo({ ...BASE, successRate: 0 }).headline,
      "1,000 種情況中，沒有一種能讓錢撐滿 30 年。",
    );
  });

  test("工作存錢期改說帳戶有沒有歸零", () => {
    assert.equal(
      summarizeMonteCarlo({ ...BASE, phase: "accumulation", successRate: 100 }).headline,
      "1,000 種情況中，每一種在這 30 年裡帳戶都沒有歸零。",
    );
    assert.equal(
      summarizeMonteCarlo({ ...BASE, phase: "accumulation", successRate: 99.7 }).headline,
      "1,000 種情況中，有 997 種在這 30 年裡帳戶都沒有歸零。",
    );
  });

  test("淨資產是 0 或負數時不寫「約有 -X」", () => {
    const zero = summarizeMonteCarlo({ ...BASE, badLuckEnding: 0 });
    assert.match(zero.detail, /運氣差時（最差一成），錢已經用完。$/);
    const negative = summarizeMonteCarlo({ ...BASE, badLuckEnding: -1_234_567 });
    assert.match(negative.detail, /運氣差時（最差一成），還欠約 123 萬。$/);
    const small = summarizeMonteCarlo({ ...BASE, medianEnding: 5000 });
    assert.match(small.detail, /^運氣一般時，第 30 年帳面上約有 5,000 元（還沒扣通膨）。/);
  });

  test("「還沒扣通膨」只寫一次，錢已經用完時跟著下一個金額", () => {
    const both = summarizeMonteCarlo(BASE);
    assert.equal(both.detail.split("還沒扣通膨").length - 1, 1);
    const medianGone = summarizeMonteCarlo({ ...BASE, medianEnding: 0, badLuckEnding: -500_000 });
    assert.equal(medianGone.detail, "運氣一般時，第 30 年帳面上錢已經用完。運氣差時（最差一成），還欠約 50 萬（還沒扣通膨）。");
    const allGone = summarizeMonteCarlo({ ...BASE, medianEnding: 0, badLuckEnding: 0 });
    assert.equal(allGone.detail, "運氣一般時，第 30 年帳面上錢已經用完。運氣差時（最差一成），錢已經用完。");
  });

  test("異常的成功率不會算出超過總數或負數", () => {
    assert.equal(summarizeMonteCarlo({ ...BASE, successRate: 150 }).okCount, 1000);
    assert.equal(summarizeMonteCarlo({ ...BASE, successRate: -5 }).okCount, 0);
    assert.equal(summarizeMonteCarlo({ ...BASE, successRate: Number.NaN }).okCount, 0);
  });

  test("用真的引擎結果算：句子裡的數字等於沒有出事的路徑數", () => {
    const result = runSimulation(
      {
        initialAssets: 12_000_000,
        monthlyContribution: 0,
        monthlyWithdrawal: 50_000,
        years: 30,
        expectedReturn: 5,
        volatility: 15,
        inflationMean: 2,
      },
      { seed: 20261205 },
    );
    const last = result.percentilePaths[result.percentilePaths.length - 1];
    const s = summarizeMonteCarlo({
      successRate: result.successRate,
      numSimulations: DEFAULT_NUM_SIMULATIONS,
      years: last.year,
      phase: "decumulation",
      medianEnding: last.p50,
      badLuckEnding: last.p10,
    });
    // successRate 與 ruinProbability 都由同一個「出事路徑數」換算，相加必為 100
    const failed = Math.round((result.ruinProbability / 100) * DEFAULT_NUM_SIMULATIONS);
    assert.equal(s.okCount, DEFAULT_NUM_SIMULATIONS - failed);
    assert.ok(s.okCount > 0 && s.okCount < DEFAULT_NUM_SIMULATIONS, `這組參數應該有部分情況不夠用，實際 ${s.okCount}`);
    assert.equal(s.headline, `1,000 種情況中，有 ${groupThousands(s.okCount)} 種在這 30 年裡錢都夠用。`);
  });
});

describe("formatting helpers", () => {
  test("groupThousands", () => {
    assert.equal(groupThousands(1000), "1,000");
    assert.equal(groupThousands(820), "820");
    assert.equal(groupThousands(1234567), "1,234,567");
    assert.equal(groupThousands(-20000), "-20,000");
  });

  // 曾經的問題：String(1e21) 是 "1e+21"，插完逗號變成「1e+21 兆元」「9.999,999,999,999,999e+24 億」
  test("groupThousands never shows scientific notation; NaN and Infinity stay as they are", () => {
    assert.equal(groupThousands(1e21), "1,000,000,000,000,000,000,000");
    assert.equal(groupThousands(-1e21), "-1,000,000,000,000,000,000,000");
    assert.equal(groupThousands(123_456.9), "123,456");
    for (const n of [1e21, 1e25, 1e30, 1e33, 1.7976931348623157e308]) {
      assert.match(groupThousands(n), /^[\d,]+$/, String(n));
    }
    assert.equal(groupThousands(Number.NaN), "NaN");
    assert.equal(groupThousands(Number.POSITIVE_INFINITY), "Infinity");
  });

  test("formatMoney 在 1 萬以下補上「元」", () => {
    assert.equal(formatMoney(5000), "5,000 元");
    assert.equal(formatMoney(25_000), "2.5 萬");
    assert.equal(formatMoney(250_000_000), "2.50 億");
  });

  test("formatMoney 給「約」用：10 萬以上取整數萬並加千分位，不留多餘的 .0", () => {
    assert.equal(formatMoney(3_200_000), "320 萬");
    assert.equal(formatMoney(27_878_033), "2,788 萬");
    assert.equal(formatMoney(23_373_000), "2,337 萬");
    assert.equal(formatMoney(30_000), "3 萬");
    assert.equal(formatMoney(12_345), "1.2 萬");
    assert.equal(formatMoney(99_960), "10 萬");
    assert.equal(formatMoney(99_995_000), "1.00 億");
    assert.equal(formatMoney(-1_234_567), "-123 萬");
    assert.equal(formatMoney(-5000), "-5,000 元");
  });
});
