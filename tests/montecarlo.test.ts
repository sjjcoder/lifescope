// lib/montecarlo.ts（瀏覽器版蒙地卡羅）測試。執行：npm test
//
// 比對基準 tests/fixtures/montecarlo-parity.json 由 scripts/mc_parity.py 直接呼叫
// backend/monte_carlo/lambda_function.py 的 run_simulation 產生（需要 Python + NumPy），改了引擎或情境就重跑一次。
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DEFAULT_NUM_SIMULATIONS,
  SimulationInputError,
  createRng,
  handleMonteCarloRequest,
  runSimulation,
  type MonteCarloResult,
} from "../lib/montecarlo.ts";
import { calculateProjection, type BasicParams } from "../lib/calculator.ts";

type Payload = Record<string, unknown>;

interface ParityFixture {
  deterministic: { name: string; payload: Payload; result: MonteCarloResult }[];
  rejected: { name: string; payload: Payload }[];
  statistical: {
    name: string;
    payload: Payload;
    stats: { p10: number; p50: number; p90: number; medianEndingWealth: number; ruinProbability: number };
    seedSpread: Record<string, number>;
  }[];
}

const fixture: ParityFixture = JSON.parse(
  readFileSync(new URL("./fixtures/montecarlo-parity.json", import.meta.url), "utf-8"),
);

// app/simulator/page.tsx 的預設參數
const PAGE_BASIC: BasicParams = {
  currentAssets: 500000,
  monthlyIncome: 50000,
  monthlyExpense: 30000,
  monthlyInvestment: 15000,
  annualReturn: 7,
  investmentYears: 30,
  inflationRate: 2,
  salaryGrowthRate: 3,
  leverageAmount: 0,
  leverageRate: 2.5,
  leverageYears: 7,
  leverageRecurYears: 0,
  isEventsEnabled: false,
  customEvents: [],
  frictionRate: 0.3,
  isInsuranceEnabled: false,
  insurancePremium: 1500,
  isBankerEnabled: false,
};

// 預設畫面按下模擬時送出的 payload（財富累積期），波動率改成 0
const PAGE_PAYLOAD_VOL0: Payload = {
  initialAssets: 500000,
  monthlyContribution: 15000,
  monthlyWithdrawal: 0,
  monthlyInsurance: 0,
  years: 30,
  expectedReturn: 7,
  volatility: 0,
  inflationMean: 2,
  blackSwanEvents: [],
  jumpProbability: 0,
  jumpImpact: 20,
  isDynamic: false,
  dynamicRatio: 20,
  lifeStages: [
    { endYear: 10, familySize: 1 },
    { endYear: 30, familySize: 3 },
    { endYear: 50, familySize: 2 },
  ],
  salaryGrowthRate: 3,
  leverageAmount: 0,
  leverageRate: 0,
  leverageYears: 0,
  leverageRecurYears: 0,
};

const RETIREMENT_VOL0: Payload = {
  ...PAGE_PAYLOAD_VOL0,
  initialAssets: 12_000_000,
  monthlyContribution: 0,
  monthlyWithdrawal: 45_000,
  lifeStages: [],
};

const NUMERIC_FIELDS = [
  "initialAssets",
  "monthlyContribution",
  "monthlyWithdrawal",
  "monthlyInsurance",
  "years",
  "expectedReturn",
  "volatility",
  "inflationMean",
  "salaryGrowthRate",
  "jumpProbability",
  "jumpImpact",
  "dynamicRatio",
  "leverageAmount",
  "leverageRate",
  "leverageYears",
  "leverageRecurYears",
];

function assertFlat(result: MonteCarloResult) {
  for (const row of result.percentilePaths) {
    assert.ok(row.p10 === row.p25 && row.p25 === row.p50 && row.p50 === row.p75 && row.p75 === row.p90, `year ${row.year} not flat`);
  }
}

describe("deterministic paths (volatility 0, no random jumps)", () => {
  test("page defaults give 27,878,033 after 30 years, matching calculateProjection every year", () => {
    const result = runSimulation(PAGE_PAYLOAD_VOL0);
    assert.equal(result.medianEndingWealth, 27_878_033);
    assert.equal(result.successRate, 100);
    assert.equal(result.ruinProbability, 0);
    assert.equal(result.percentilePaths.length, 31);
    assertFlat(result);

    const projection = calculateProjection(PAGE_BASIC);
    assert.deepEqual(
      result.percentilePaths.map((row) => row.p50),
      projection.map((row) => row.assets),
    );
  });

  test("leverage with refinancing matches calculateProjection every year", () => {
    const leverage = { leverageAmount: 1_000_000, leverageRate: 2.5, leverageYears: 7, leverageRecurYears: 7 };
    const result = runSimulation({ ...PAGE_PAYLOAD_VOL0, ...leverage });
    assertFlat(result);
    const projection = calculateProjection({ ...PAGE_BASIC, ...leverage });
    assert.deepEqual(
      result.percentilePaths.map((row) => row.p50),
      projection.map((row) => row.assets),
    );
  });

  test("seed does not matter when nothing is random", () => {
    assert.deepEqual(runSimulation(RETIREMENT_VOL0, { seed: 1 }), runSimulation(RETIREMENT_VOL0, { seed: 2 }));
    assert.deepEqual(runSimulation(RETIREMENT_VOL0), runSimulation(RETIREMENT_VOL0, { seed: 3 }));
  });

  describe("identical to the Lambda (Python) output", () => {
    assert.ok(fixture.deterministic.length > 0);
    for (const c of fixture.deterministic) {
      test(c.name, () => {
        assert.deepStrictEqual(runSimulation(c.payload, { seed: 1 }), c.result);
      });
    }
  });
});

// 曾經的問題：利率小到 (1 + r)^n 在浮點數裡等於 1（例如 1e-14%）時丟錯（比照舊 Lambda 的 ZeroDivisionError），
// 複利試算卻算得出來，三邊不一致。現在和 lib/calculator.ts、backend/report/engine.py 一樣照 0% 算。
// 舊 Lambda 照舊會拒絕，所以 scripts/mc_parity.py 不再把這一項列在 rejected。
describe("loans at tiny interest rates", () => {
  test("a rate too small for the annuity formula is treated as 0%, like the other two engines", () => {
    const loan = { volatility: 0, leverageAmount: 1_000_000, leverageYears: 5 };
    const zero = runSimulation({ ...loan, leverageRate: 0 }, { numSimulations: 10 });
    for (const rate of [1e-14, 1e-12, 1e-8]) {
      assert.deepEqual(runSimulation({ ...loan, leverageRate: rate }, { numSimulations: 10 }), zero, `${rate}%`);
    }
    assert.ok(!fixture.rejected.some((c) => /too small to amortize/.test(c.name)), "比對基準不再要求丟錯");
  });
});

describe("input validation and clamping (same rules as the Lambda's _num)", () => {
  test("rejects every payload the Lambda rejects", () => {
    assert.ok(fixture.rejected.length > 0);
    for (const c of fixture.rejected) {
      assert.throws(() => runSimulation(c.payload), SimulationInputError, c.name);
    }
  });

  test("rejects NaN, Infinity, null, booleans, strings, arrays and objects in numeric fields", () => {
    for (const field of NUMERIC_FIELDS) {
      for (const bad of [NaN, Infinity, -Infinity, null, true, false, "100", [], {}]) {
        assert.throws(() => runSimulation({ [field]: bad }), SimulationInputError, `${field} = ${String(bad)}`);
      }
    }
  });

  test("rejects a payload that is not a plain object", () => {
    for (const bad of [null, undefined, [], "x", 5, true]) {
      assert.throws(() => runSimulation(bad), SimulationInputError);
    }
  });

  test("infinite stage or event years are rejected like Python's OverflowError", () => {
    assert.throws(() => runSimulation({ volatility: 0, lifeStages: [{ endYear: Infinity }] }), SimulationInputError);
    assert.throws(() => runSimulation({ volatility: 0, blackSwanEvents: [{ year: -Infinity, drop: 10 }] }), SimulationInputError);
  });

  test("missing or undefined fields use the Lambda defaults", () => {
    const defaults = {
      initialAssets: 10_000_000,
      monthlyContribution: 10_000,
      monthlyWithdrawal: 50_000,
      monthlyInsurance: 0,
      years: 40,
      expectedReturn: 7,
      volatility: 0,
      inflationMean: 2,
      salaryGrowthRate: 0,
      jumpProbability: 0,
      jumpImpact: 20,
      isDynamic: false,
      dynamicRatio: 20,
      leverageAmount: 0,
      leverageRate: 0,
      leverageYears: 0,
      leverageRecurYears: 0,
      lifeStages: [],
      blackSwanEvents: [],
    };
    const expected = runSimulation(defaults);
    assert.deepEqual(runSimulation({ volatility: 0 }), expected);
    assert.deepEqual(runSimulation({ volatility: 0, years: undefined, lifeStages: undefined }), expected);
    assert.equal(expected.percentilePaths.length, 41);
  });

  test("out-of-range numbers are clamped to the Lambda bounds", () => {
    const cases: [Payload, Payload, Payload?][] = [
      [{ initialAssets: 1e12 }, { initialAssets: 1e10 }],
      [{ initialAssets: -5 }, { initialAssets: 0 }],
      [{ monthlyContribution: 1e9 }, { monthlyContribution: 1e7 }],
      [{ monthlyContribution: -1 }, { monthlyContribution: 0 }],
      [{ monthlyWithdrawal: 2e7 }, { monthlyWithdrawal: 1e7 }, RETIREMENT_VOL0],
      [{ monthlyInsurance: 5e6 }, { monthlyInsurance: 1e6 }],
      [{ years: 150 }, { years: 100 }],
      [{ years: 0 }, { years: 1 }],
      [{ years: 10.9 }, { years: 10 }],
      [{ years: -3.7 }, { years: 1 }],
      [{ expectedReturn: -999 }, { expectedReturn: -50 }],
      [{ expectedReturn: 500 }, { expectedReturn: 100 }],
      [{ volatility: -5 }, { volatility: 0 }],
      [{ volatility: 150 }, { volatility: 100 }],
      [{ inflationMean: 80 }, { inflationMean: 50 }, RETIREMENT_VOL0],
      [{ inflationMean: -1 }, { inflationMean: 0 }, RETIREMENT_VOL0],
      [{ salaryGrowthRate: 99 }, { salaryGrowthRate: 20 }],
      [{ jumpProbability: 150 }, { jumpProbability: 100 }],
      [{ jumpProbability: 100, jumpImpact: 150 }, { jumpProbability: 100, jumpImpact: 100 }],
      [{ isDynamic: true, expectedReturn: -5, dynamicRatio: 150 }, { isDynamic: true, expectedReturn: -5, dynamicRatio: 100 }, RETIREMENT_VOL0],
      [{ leverageAmount: 2e10, leverageYears: 5 }, { leverageAmount: 1e10, leverageYears: 5 }],
      [{ leverageAmount: 1e6, leverageYears: 5, leverageRate: 200 }, { leverageAmount: 1e6, leverageYears: 5, leverageRate: 100 }],
      [{ leverageAmount: 1e6, leverageRate: 2.5, leverageYears: 7.8 }, { leverageAmount: 1e6, leverageRate: 2.5, leverageYears: 7 }],
      [{ leverageAmount: 1e6, leverageRate: 2.5, leverageYears: 5, leverageRecurYears: 3.9 }, { leverageAmount: 1e6, leverageRate: 2.5, leverageYears: 5, leverageRecurYears: 3 }],
      [{ leverageAmount: 1e6, leverageRate: 2.5, leverageYears: 150 }, { leverageAmount: 1e6, leverageRate: 2.5, leverageYears: 100 }],
    ];
    for (const [input, clamped, base = PAGE_PAYLOAD_VOL0] of cases) {
      assert.deepEqual(
        runSimulation({ ...base, ...input }, { seed: 11 }),
        runSimulation({ ...base, ...clamped }, { seed: 11 }),
        JSON.stringify(input),
      );
    }
  });

  test("a loan without a repayment period is ignored", () => {
    assert.deepEqual(
      runSimulation({ ...PAGE_PAYLOAD_VOL0, leverageAmount: 1_000_000, leverageRate: 2.5, leverageYears: 0 }),
      runSimulation(PAGE_PAYLOAD_VOL0),
    );
  });

  test("crash events outside the simulated years are ignored, not moved to the last year", () => {
    assert.deepEqual(
      runSimulation({ ...RETIREMENT_VOL0, blackSwanEvents: [{ year: 31, drop: 80 }, { year: 0, drop: 80 }] }),
      runSimulation(RETIREMENT_VOL0),
    );
  });

  test("numSimulations must be a whole number in range", () => {
    for (const bad of [0, -1, 1.5, 200_001, NaN]) {
      assert.throws(() => runSimulation({ volatility: 0 }, { numSimulations: bad }), RangeError);
    }
  });
});

describe("random paths", () => {
  const RANDOM: Payload = { ...PAGE_PAYLOAD_VOL0, volatility: 15, jumpProbability: 5, jumpImpact: 20 };

  test("result has the shape the page expects (1,000 paths, whole numbers, year 0..years)", () => {
    const result = runSimulation(RANDOM, { seed: 5 });
    assert.equal(DEFAULT_NUM_SIMULATIONS, 1000);
    assert.equal(result.percentilePaths.length, 31);
    result.percentilePaths.forEach((row, i) => {
      assert.equal(row.year, i);
      for (const key of ["p90", "p75", "p50", "p25", "p10"] as const) {
        assert.ok(Number.isInteger(row[key]), `${key} in year ${i}`);
      }
      assert.ok(row.p10 <= row.p25 && row.p25 <= row.p50 && row.p50 <= row.p75 && row.p75 <= row.p90);
    });
    assert.equal(result.medianEndingWealth, result.percentilePaths[30].p50);
    // 1,000 條路徑：成功率以 0.1 個百分點為單位
    assert.ok(Number.isInteger(Math.round(result.successRate * 10)));
    assert.equal(Math.round((result.successRate + result.ruinProbability) * 100), 10000);
  });

  test("same seed gives the same result; different seeds and no seed do not", () => {
    assert.deepEqual(runSimulation(RANDOM, { seed: 42 }), runSimulation(RANDOM, { seed: 42 }));
    assert.notDeepEqual(runSimulation(RANDOM, { seed: 42 }), runSimulation(RANDOM, { seed: 43 }));
    assert.notDeepEqual(runSimulation(RANDOM), runSimulation(RANDOM));
  });

  test("normal and uniform generators have the right moments", () => {
    const rng = createRng(2026);
    const n = 200_000;
    let sum = 0;
    let sumSq = 0;
    let uMin = 1;
    let uMax = 0;
    for (let i = 0; i < n; i++) {
      const z = rng.normal();
      sum += z;
      sumSq += z * z;
      const u = rng.uniform();
      uMin = Math.min(uMin, u);
      uMax = Math.max(uMax, u);
    }
    const mean = sum / n;
    const sd = Math.sqrt(sumSq / n - mean * mean);
    assert.ok(Math.abs(mean) < 0.01, `mean ${mean}`);
    assert.ok(Math.abs(sd - 1) < 0.01, `sd ${sd}`);
    assert.ok(uMin >= 0 && uMax < 1);
  });

  describe("statistics match the Python version (2%; ruin probability 1.5 points)", () => {
    // 基準是 Python 50 個種子 × 20,000 條路徑的平均；TS 這邊跑 200,000 條，讓兩邊的抽樣雜訊都遠小於 2%
    const TS_PATHS = 200_000;
    const TS_SEED = 20261204;
    assert.ok(fixture.statistical.length >= 3);
    for (const c of fixture.statistical) {
      test(c.name, () => {
        const result = runSimulation(c.payload, { numSimulations: TS_PATHS, seed: TS_SEED });
        const final = result.percentilePaths[result.percentilePaths.length - 1];
        const actual = { p10: final.p10, p50: final.p50, p90: final.p90, medianEndingWealth: result.medianEndingWealth };
        for (const key of ["p10", "p50", "p90", "medianEndingWealth"] as const) {
          const expected = c.stats[key];
          const relative = Math.abs(actual[key] - expected) / Math.max(Math.abs(expected), 1);
          assert.ok(relative <= 0.02, `${key}: ts=${actual[key]} py=${expected} (${(relative * 100).toFixed(2)}%)`);
        }
        const ruinDiff = Math.abs(result.ruinProbability - c.stats.ruinProbability);
        assert.ok(ruinDiff <= 1.5, `ruin: ts=${result.ruinProbability} py=${c.stats.ruinProbability}`);
      });
    }
  });
});

describe("worker message handling", () => {
  test("returns the result with the request id", () => {
    const response = handleMonteCarloRequest({ id: 7, payload: PAGE_PAYLOAD_VOL0 });
    assert.deepEqual(response, { id: 7, ok: true, result: runSimulation(PAGE_PAYLOAD_VOL0) });
  });

  test("reports bad input separately from other failures", () => {
    assert.deepEqual(handleMonteCarloRequest({ id: 8, payload: { years: "ten" } }), { id: 8, ok: false, reason: "input" });
    assert.deepEqual(
      handleMonteCarloRequest(null as unknown as { id: number; payload: unknown }),
      { id: -1, ok: false, reason: "internal" },
    );
  });
});
