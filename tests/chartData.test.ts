// lib/chartData.ts：圖、提示框、「用表格看」共用的資料。執行：npm test
// 曾經的問題（Recharts 版）：圖、提示框、表格各算各的，事件、保險理賠、portfolioValue 為 0、很小的貸款都會讓兩邊說的不一樣。
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { calculateProjection, type BasicParams, type CustomEvent, type YearlyData } from "../lib/calculator.ts";
import {
  activeEventNames,
  buildCompareModel,
  buildFanModel,
  buildGoalModel,
  buildProjectionModel,
  describeGap,
  describeYearEvents,
  formatAxisMoney,
  projectionHasLoan,
  toPlotValue,
  tooltipFromTable,
  tooltipText,
  yearRowLabel,
  type ChartTableData,
} from "../lib/chartData.ts";
import { formatWanCell } from "../lib/money.ts";

const BASE: BasicParams = {
  currentAssets: 1_000_000,
  monthlyIncome: 60_000,
  monthlyExpense: 30_000,
  monthlyInvestment: 20_000,
  annualReturn: 6,
  investmentYears: 10,
  inflationRate: 2,
  salaryGrowthRate: 0,
};

const EVENT_COLUMN = "這一年的事件（實際計入）";
const PORTFOLIO_COLUMN = "投資帳戶總市值（含借的錢）";
const LOAN_COLUMN = "還沒還完的貸款";

function cell(table: ChartTableData, year: number, column: string): string {
  const row = table.rows.find((r) => r.label === yearRowLabel(year));
  assert.ok(row, `找不到第 ${year} 年`);
  const index = table.columns.indexOf(column);
  assert.ok(index >= 0, `找不到欄位 ${column}`);
  return row.cells[index];
}

/** 提示框的第 i 年要和表格第 i 列一字不差（同一份資料） */
function assertTooltipMatchesTable(table: ChartTableData) {
  table.rows.forEach((row, i) => {
    const tip = tooltipFromTable(table, i);
    assert.ok(tip);
    assert.equal(tip.title, row.label);
    assert.deepEqual(
      tip.items,
      table.columns.map((label, c) => ({ label, value: row.cells[c] })),
    );
  });
}

describe("the chart, its tooltip and the table come from one model", () => {
  test("every row of the projection table is exactly what the tooltip shows for that year", () => {
    const model = buildProjectionModel(calculateProjection(BASE), []);
    assert.ok(model);
    assert.equal(model.years.length, model.table.rows.length);
    assert.equal(model.assets.length, model.table.rows.length);
    assertTooltipMatchesTable(model.table);
  });

  test("plotted values are the unrounded numbers the table formats (no rounding to 萬 first)", () => {
    const data = calculateProjection(BASE);
    const model = buildProjectionModel(data, []);
    assert.ok(model);
    data.forEach((d, i) => {
      assert.equal(model.assets[i], d.assets);
      assert.equal(model.realAssets[i], d.realAssets);
      assert.equal(model.invested[i], d.invested);
      assert.equal(model.table.rows[i].cells[0], formatWanCell(d.assets));
    });
  });

  test("the other three charts also show their own table row in the tooltip", () => {
    const fan = buildFanModel([
      { year: 0, p10: 1e6, p25: 1e6, p50: 1e6, p75: 1e6, p90: 1e6 },
      { year: 1, p10: -2e5, p25: 5e5, p50: 1.1e6, p75: 1.4e6, p90: 2e6 },
    ]);
    const compare = buildCompareModel(
      [
        { year: 0, rentNetWorth: 3e6, buyNetWorth: 3e6, rentCumCost: 0, buyCumCost: 0 },
        { year: 1, rentNetWorth: 3.2e6, buyNetWorth: 3.05e6, rentCumCost: 1, buyCumCost: 1 },
      ],
      20,
      30,
    );
    const goal = buildGoalModel(
      [
        { year: 0, current: 1e6, required: 1e6 },
        { year: 1, current: 1.3e6, required: 2e6 },
      ],
      1e7,
    );
    for (const model of [fan, compare, goal]) {
      assert.ok(model);
      assertTooltipMatchesTable(model.table);
      assert.equal(model.years.length, model.table.rows.length);
    }
  });

  test("out-of-range indexes give no tooltip; the spoken version reads every column", () => {
    const table: ChartTableData = { caption: "c", rowHeader: "年", columns: ["甲", "乙"], rows: [{ label: "第 1 年", cells: ["1 萬", "2 萬"] }] };
    assert.equal(tooltipFromTable(table, -1), null);
    assert.equal(tooltipFromTable(table, 1), null);
    assert.equal(tooltipFromTable(table, 0.5), null);
    assert.equal(tooltipText(tooltipFromTable(table, 0)!), "第 1 年。甲：1 萬。乙：2 萬。");
  });

  test("no data means no chart", () => {
    assert.equal(buildProjectionModel([], []), null);
    assert.equal(buildFanModel([]), null);
    assert.equal(buildCompareModel([]), null);
    assert.equal(buildGoalModel([], 1e7), null);
  });
});

describe("life events in the projection chart", () => {
  const illness: CustomEvent = { year: 5, name: "生病", amount: -600_000, type: "interruption", duration: 3, isInsurable: true };

  function projection(event: CustomEvent, insured: boolean) {
    const params: BasicParams = {
      ...BASE,
      isEventsEnabled: true,
      customEvents: [event],
      isBankerEnabled: insured,
      isInsuranceEnabled: insured,
      insurancePremium: insured ? 3000 : 0,
      frictionRate: 0,
    };
    const data = calculateProjection(params);
    const model = buildProjectionModel(data, [event]);
    assert.ok(model);
    return { data, model };
  }

  // 審查第 3 條：收入中斷的第二年以後也要看得到；有保險理賠時顯示實際計入的 0，不是原本的 -60 萬
  test("an insured multi-year interruption shows 0 in every year it lasts, in the table and the tooltip", () => {
    const { data, model } = projection(illness, true);
    for (const year of [5, 6, 7]) {
      assert.equal(data[year].eventImpact, 0, `試算第 ${year} 年實際計入 0`);
      assert.equal(cell(model.table, year, EVENT_COLUMN), "生病：合計 0 元");
      const tip = tooltipFromTable(model.table, year);
      assert.ok(tip?.items.some((item) => item.label === EVENT_COLUMN && item.value === "生病：合計 0 元"));
    }
    for (const year of [4, 8]) assert.equal(cell(model.table, year, EVENT_COLUMN), "—");
  });

  test("without insurance the same interruption counts the full amount every year", () => {
    const { data, model } = projection(illness, false);
    for (const year of [5, 6, 7]) {
      assert.equal(data[year].eventImpact, -600_000);
      assert.equal(cell(model.table, year, EVENT_COLUMN), "生病：支出 60 萬元");
    }
  });

  test("insurance never covers a one-time event", () => {
    const car: CustomEvent = { year: 3, name: "買車", amount: -800_000, type: "one-time", isInsurable: true };
    const { model } = projection(car, true);
    assert.equal(cell(model.table, 3, EVENT_COLUMN), "買車：支出 80 萬元");
    assert.equal(cell(model.table, 4, EVENT_COLUMN), "—");
  });

  test("activeEventNames uses the same rule as the calculation (isEventActiveInYear)", () => {
    assert.deepEqual(activeEventNames([illness], 4), []);
    assert.deepEqual(activeEventNames([illness], 5), ["生病"]);
    assert.deepEqual(activeEventNames([illness], 7), ["生病"]);
    assert.deepEqual(activeEventNames([illness], 8), []);
    assert.deepEqual(activeEventNames([{ year: 2, name: "", amount: 1 }], 2), ["事件"]);
  });

  test("describeYearEvents: income, spending, small amounts in 元, and nothing", () => {
    assert.equal(describeYearEvents(["遺產"], 1_000_000), "遺產：收入 100 萬元");
    assert.equal(describeYearEvents(["罰單"], -600), "罰單：支出 600 元");
    assert.equal(describeYearEvents([], 0), "—");
    assert.equal(describeYearEvents(["生病"], 0), "生病：合計 0 元");
  });

  test("markers sit on the purchasing-power line at the year the event starts; same-year events share one marker", () => {
    const events: CustomEvent[] = [
      illness,
      { year: 5, name: "結婚", amount: -300_000, type: "one-time" },
      { year: 2, name: "", amount: 100_000 },
      { year: 99, name: "太遠", amount: 1 }, // 超過試算年數：不畫
    ];
    const data = calculateProjection({ ...BASE, isEventsEnabled: true, customEvents: events });
    const model = buildProjectionModel(data, events);
    assert.ok(model);
    assert.deepEqual(model.markers, [
      { year: 5, index: 0, names: ["生病", "結婚"], value: data[5].realAssets },
      { year: 2, index: 2, names: ["事件"], value: data[2].realAssets },
    ]);
  });

  test("without events there is no event column and no marker", () => {
    const model = buildProjectionModel(calculateProjection(BASE), []);
    assert.ok(model);
    assert.equal(model.hasEvents, false);
    assert.ok(!model.table.columns.includes(EVENT_COLUMN));
    assert.deepEqual(model.markers, []);
  });
});

describe("loans: one hasLoan for the table columns, the portfolio line and the dashed line", () => {
  test("projectionHasLoan looks at the unrounded balance", () => {
    const row = (loanBalance?: number): YearlyData => ({ year: 0, assets: 0, realAssets: 0, invested: 0, returns: 0, loanBalance });
    assert.equal(projectionHasLoan([row(3000)]), true, "不到 5,000 元的貸款也算（以前四捨五入成 0 萬就不算）");
    assert.equal(projectionHasLoan([row(0), row(1)]), true);
    assert.equal(projectionHasLoan([row(0)]), false);
    assert.equal(projectionHasLoan([row(undefined)]), false);
  });

  // 審查第 3 條：不到 5,000 元的貸款，表格有欄位、圖卻沒有線
  test("a 3,000 元 loan gives both the table columns and the portfolio line", () => {
    const model = buildProjectionModel(calculateProjection({ ...BASE, leverageAmount: 3000, leverageRate: 3, leverageYears: 5 }), []);
    assert.ok(model);
    assert.equal(model.hasLoan, true);
    assert.ok(model.table.columns.includes(PORTFOLIO_COLUMN));
    assert.ok(model.table.columns.includes(LOAN_COLUMN));
    assert.ok(model.portfolio, "要畫「投資帳戶總市值」那條線");
    assert.equal(model.portfolio.length, model.years.length);
  });

  test("no loan: no loan columns and no portfolio line", () => {
    const model = buildProjectionModel(calculateProjection(BASE), []);
    assert.ok(model);
    assert.equal(model.hasLoan, false);
    assert.equal(model.portfolio, null);
    assert.deepEqual(model.table.columns, ["帳面淨資產（還沒扣通膨）", "換算成今天的購買力（扣掉通膨）", "累計投入本金"]);
  });

  // 審查第 3 條：portfolioValue 用真值判斷時，剛好 0 元會被換成帳面淨資產
  test("a portfolio value of exactly 0 stays 0 in the chart and the table", () => {
    const data: YearlyData[] = [
      { year: 0, assets: 0, realAssets: 0, invested: 0, returns: 0, portfolioValue: 1_000_000, loanBalance: 1_000_000, eventImpact: 0 },
      { year: 1, assets: -850_000, realAssets: -833_000, invested: 0, returns: 0, portfolioValue: 0, loanBalance: 850_000, eventImpact: 0 },
    ];
    const model = buildProjectionModel(data, []);
    assert.ok(model?.portfolio);
    assert.equal(model.portfolio[1], 0);
    assert.equal(cell(model.table, 1, PORTFOLIO_COLUMN), "0 萬");
    assert.equal(cell(model.table, 1, LOAN_COLUMN), "85 萬");
  });

  test("a missing portfolio value falls back to the net worth (??), in both places", () => {
    const data: YearlyData[] = [{ year: 0, assets: 500_000, realAssets: 500_000, invested: 0, returns: 0, loanBalance: 10_000 }];
    const model = buildProjectionModel(data, []);
    assert.ok(model?.portfolio);
    assert.equal(model.portfolio[0], 500_000);
    assert.equal(cell(model.table, 0, PORTFOLIO_COLUMN), "50 萬");
  });
});

describe("axis labels and plotted values", () => {
  test("money ticks use 元／萬／億 and never scientific notation", () => {
    assert.equal(formatAxisMoney(0), "0");
    assert.equal(formatAxisMoney(-0), "0");
    assert.equal(formatAxisMoney(5000), "5,000 元");
    assert.equal(formatAxisMoney(10_000), "1 萬");
    assert.equal(formatAxisMoney(15_000), "1.5 萬");
    assert.equal(formatAxisMoney(2_000_000), "200 萬");
    assert.equal(formatAxisMoney(25_000_000), "2,500 萬");
    assert.equal(formatAxisMoney(100_000_000), "1 億");
    assert.equal(formatAxisMoney(150_000_000), "1.5 億");
    assert.equal(formatAxisMoney(-3_000_000), "-300 萬");
    assert.equal(formatAxisMoney(0.1 + 0.2), "0", "浮點誤差不會變成小數");
    assert.equal(formatAxisMoney(Number.NaN), "");
    for (const huge of [1e15, 1e21, 3.4e17, -1e30]) {
      const label = formatAxisMoney(huge);
      assert.doesNotMatch(label, /e[+-]/i, label);
      assert.match(label, / 億$/);
    }
  });

  test("values that are not finite become gaps instead of breaking the chart", () => {
    assert.equal(toPlotValue(Number.NaN), null);
    assert.equal(toPlotValue(Number.POSITIVE_INFINITY), null);
    assert.equal(toPlotValue(undefined), null);
    assert.equal(toPlotValue(0), 0);
    assert.equal(toPlotValue(-5), -5);
  });
});

describe("reference lines", () => {
  test("the fan chart always marks 0 元", () => {
    const model = buildFanModel([{ year: 0, p10: 1, p25: 2, p50: 3, p75: 4, p90: 5 }]);
    assert.deepEqual(model?.references, [{ axis: "y", value: 0, label: "0 元：錢用完", tone: "danger" }]);
  });

  test("the housing chart marks the year the mortgage is paid off only when it is inside the comparison", () => {
    const data = [{ year: 0, rentNetWorth: 1, buyNetWorth: 1, rentCumCost: 0, buyCumCost: 0 }];
    assert.deepEqual(buildCompareModel(data, 20, 30)?.references, [{ axis: "x", value: 20, label: "✨ 第 20 年房貸繳清", tone: "muted" }]);
    assert.deepEqual(buildCompareModel(data, 30, 30)?.references.length, 1);
    assert.deepEqual(buildCompareModel(data, 31, 30)?.references, []);
    assert.deepEqual(buildCompareModel(data, undefined, 30)?.references, []);
  });

  test("the goal line uses the same 萬 wording as the table caption", () => {
    const model = buildGoalModel([{ year: 0, current: 0, required: 0 }], 123_456_789);
    assert.deepEqual(model?.references, [{ axis: "y", value: 123_456_789, label: "🎯 目標 1 億 2,346 萬", tone: "target" }]);
    assert.match(model?.table.caption ?? "", /目標 1 億 2,346 萬/);
  });

  test("describeGap says which is more, or about the same", () => {
    assert.equal(describeGap(3_200_000, 3_000_000), "租屋多 20 萬");
    assert.equal(describeGap(3_000_000, 3_350_000), "買房多 35 萬");
    assert.equal(describeGap(3_000_000, 3_004_999), "差不多");
  });
});
