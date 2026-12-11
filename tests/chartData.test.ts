// lib/chartData.ts：圖、提示框、「用表格看」共用的資料。執行：npm test
// 曾經的問題（Recharts 版）：圖、提示框、表格各算各的，事件、保險理賠、portfolioValue 為 0、很小的貸款都會讓兩邊說的不一樣。
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { CategoryScale, Chart, LinearScale, LineController, LineElement, PointElement } from "chart.js";
import { fakeCanvas } from "./fakeCanvas.ts";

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
  layoutMarkerButtons,
  MARKER_BUTTON_SIZE,
  MARKER_LABEL_GAP,
  MARKER_MIN_DISTANCE,
  markerLabelExtent,
  MIN_AXIS_SPAN,
  projectionHasLoan,
  toPlotValue,
  tooltipFromTable,
  tooltipText,
  yAxisSuggestedRange,
  yearRowLabel,
  Y_TICK_LIMIT,
  type ChartTableData,
  type EventMarker,
  type MarkerPoint,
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
    // 負數和提示框、表格一樣寫「負 」：細小的「-」在 14px 灰字裡容易看漏
    assert.equal(formatAxisMoney(-3_000_000), "負 300 萬");
    assert.equal(formatAxisMoney(-150_000_000), "負 1.5 億");
    assert.equal(formatAxisMoney(-5000), "負 5,000 元");
    assert.equal(formatAxisMoney(-0.4), "0", "四捨五入成 0 時不帶「負」");
    assert.equal(formatAxisMoney(-3_000_000), formatWanCell(-3_000_000), "和表格同一個寫法");
    assert.equal(formatAxisMoney(0.1 + 0.2), "0", "浮點誤差不會變成小數");
    assert.equal(formatAxisMoney(Number.NaN), "");
    for (const huge of [1e15, 1e21, 3.4e17, -1e30]) {
      const label = formatAxisMoney(huge);
      assert.doesNotMatch(label, /e[+-]/i, label);
      assert.match(label, / 億$/);
    }
  });

  // 曾經的問題：超過 2^53（約 9 千兆）的金額，double 已經表示不了每一元，餘數算出來是誤差，
  // 刻度變成「9,990,000,000,000,000.134217728 億」「24,999,999,999,999,997,902,848.35184372088832 億」。
  test("axis labels above Number.MAX_SAFE_INTEGER have no made-up decimals", () => {
    for (let exp = 16; exp <= 300; exp += 1) {
      for (const m of [1, 1.5, 2.5, 7.3, 9.99]) {
        for (const value of [m * 10 ** exp, -m * 10 ** exp]) {
          const label = formatAxisMoney(value);
          assert.doesNotMatch(label, /\./, `${value} → ${label}`);
          assert.doesNotMatch(label, /e[+-]/i, `${value} → ${label}`);
        }
      }
    }
    assert.equal(formatAxisMoney(9.990000000000001e23), "9,990,000,000,000,000 億");
    // 2^53 以內照舊留小數
    assert.equal(formatAxisMoney(1_234_567_800_000_000), "12,345,678 億");
    assert.equal(formatAxisMoney(1_250_000_000_000_000), "12,500,000 億");
    assert.equal(formatAxisMoney(150_000_000), "1.5 億");
  });

  // 圖表摘要（螢幕閱讀器唸的）也用 formatTWD：很大的數字不能唸成科學記號
  test("chart summaries never contain scientific notation", () => {
    const huge = 3.884527967770364e30;
    const summaries = [
      buildCompareModel([{ year: 50, rentNetWorth: huge, buyNetWorth: huge / 3, rentCumCost: 0, buyCumCost: 0 }])!.summary,
      buildFanModel([{ year: 30, p10: huge, p25: huge, p50: huge, p75: huge, p90: huge }])!.summary,
      buildGoalModel([{ year: 30, current: huge, required: huge }], huge)!.summary,
    ];
    for (const summary of summaries) assert.doesNotMatch(summary, /e[+-]\d/i, summary);
  });

  test("yAxisSuggestedRange: reference lines are always inside; tiny or all-zero data still spans 1 萬", () => {
    assert.deepEqual(yAxisSuggestedRange([0, 0, 0]), { suggestedMin: undefined, suggestedMax: MIN_AXIS_SPAN });
    assert.deepEqual(yAxisSuggestedRange([null, 0, Number.NaN]), { suggestedMin: undefined, suggestedMax: MIN_AXIS_SPAN });
    assert.deepEqual(yAxisSuggestedRange([0, 3000]), { suggestedMin: undefined, suggestedMax: MIN_AXIS_SPAN });
    assert.deepEqual(yAxisSuggestedRange([0, -3000]), { suggestedMin: -MIN_AXIS_SPAN, suggestedMax: undefined });
    assert.deepEqual(yAxisSuggestedRange([-200, 300]), { suggestedMin: -MIN_AXIS_SPAN, suggestedMax: MIN_AXIS_SPAN });
    // 1 萬以上交給 Chart.js 自己挑刻度
    assert.deepEqual(yAxisSuggestedRange([0, 2_000_000]), { suggestedMin: undefined, suggestedMax: undefined });
    // 參考線（0 元、目標）一定包含
    assert.deepEqual(yAxisSuggestedRange([0, 2_000_000], [0]), { suggestedMin: 0, suggestedMax: 0 });
    assert.deepEqual(yAxisSuggestedRange([0, 2_000_000], [30_000_000]), { suggestedMin: 30_000_000, suggestedMax: 30_000_000 });
    assert.deepEqual(yAxisSuggestedRange([0, 0], [0]), { suggestedMin: 0, suggestedMax: MIN_AXIS_SPAN });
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

// 用 Chart.js 本身算 Y 軸刻度（canvas 換成只會量字寬的假物件），再用 formatAxisMoney 轉成畫面上的字。
// 設定和 components/charts/ChartCanvas.tsx 的 Y 軸一樣（tests/charts.test.ts 檢查那邊用的是同一組）。
// 曾經的問題：現有資產與月投資額都拉到 0 時，資產全是 0，刻度變成「0、0、0、1 元、1 元、1 元」。
describe("Y axis ticks drawn by Chart.js", () => {
  Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale);

  function tickLabels(values: number[], references: number[] = []): string[] {
    const chart = new Chart(fakeCanvas(600, 340), {
      type: "line",
      data: { labels: values.map((_, i) => i), datasets: [{ data: values }] },
      options: {
        responsive: false,
        animation: false,
        scales: {
          y: {
            type: "linear",
            beginAtZero: true,
            ...yAxisSuggestedRange(values, references),
            ticks: { maxTicksLimit: Y_TICK_LIMIT, precision: 0 },
          },
        },
      },
    });
    try {
      return chart.scales.y.ticks.map((tick) => formatAxisMoney(tick.value));
    } finally {
      chart.destroy();
    }
  }

  function assertDistinct(labels: string[]) {
    assert.equal(new Set(labels).size, labels.length, `刻度重複：${labels.join("、")}`);
  }

  test("all-zero data: distinct ticks up to 1 萬, no made-up 1 元", () => {
    const zero = calculateProjection({ ...BASE, currentAssets: 0, monthlyInvestment: 0, investmentYears: 30 });
    assert.ok(zero.every((d) => d.assets === 0 && d.realAssets === 0 && d.invested === 0), "兩個滑桿都在最小值 0 時，資產全是 0");
    const labels = tickLabels(zero.map((d) => d.assets));
    assertDistinct(labels);
    assert.deepEqual(labels, ["0", "2,000 元", "4,000 元", "6,000 元", "8,000 元", "1 萬"]);
  });

  test("small amounts: whole-元 ticks only, never repeated", () => {
    for (const values of [[0, 3], [0, 1], [0, 300, 500], [0, -3000], [0, -2, 0]]) {
      const labels = tickLabels(values);
      assertDistinct(labels);
      for (const label of labels) assert.doesNotMatch(label, /\./, `不到 1 元的刻度：${label}`);
    }
    assert.deepEqual(tickLabels([0, -3000]), ["負 1 萬", "負 8,000 元", "負 6,000 元", "負 4,000 元", "負 2,000 元", "0"]);
  });

  test("ordinary amounts are untouched: Chart.js picks round 萬 ticks", () => {
    const labels = tickLabels([500_000, 2_000_000, 21_347_917]);
    assertDistinct(labels);
    assert.equal(labels[0], "0");
    assert.ok(labels.every((label) => label === "0" || / 萬$/.test(label)), labels.join("、"));
  });
});

describe("event marker buttons (layoutMarkerButtons)", () => {
  const marker = (year: number, ...names: string[]): EventMarker => ({ year, index: year, names, value: 0 });
  /** 手機 375px：卡片裡的圖約 303px 寬，繪圖區約 220px，30 年每年約 7.3px */
  const phoneX = (year: number) => 60 + year * 7.3;
  /** 桌機：繪圖區約 590px，每年約 20px */
  const desktopX = (year: number) => 70 + year * 19.7;

  test("「第 3 年結婚、第 5 年買房」on a phone: one button, both names, jumps to year 3", () => {
    const points: MarkerPoint[] = [
      { marker: marker(5, "買房"), x: phoneX(5), y: 180 },
      { marker: marker(3, "結婚"), x: phoneX(3), y: 200 },
    ];
    const buttons = layoutMarkerButtons(points, 303);
    assert.equal(buttons.length, 1);
    assert.deepEqual(buttons[0].markers.map((m) => m.year), [3, 5]);
    assert.equal(buttons[0].x, phoneX(3));
    assert.equal(buttons[0].y, 200);
    assert.equal(buttons[0].label, "🌟 結婚、買房");
    assert.equal(buttons[0].ariaLabel, "人生事件：第 3 年 結婚；第 5 年 買房。按一下到第 3 年這個事件的設定");
  });

  test("the same two events on a desktop also merge (about 39px apart, under 52px)", () => {
    const buttons = layoutMarkerButtons(
      [
        { marker: marker(3, "結婚"), x: desktopX(3), y: 200 },
        { marker: marker(5, "買房"), x: desktopX(5), y: 180 },
      ],
      660,
    );
    assert.equal(buttons.length, 1);
  });

  test("far apart events keep their own buttons, names and the old wording", () => {
    const buttons = layoutMarkerButtons(
      [
        { marker: marker(3, "結婚"), x: desktopX(3), y: 200 },
        { marker: marker(20, "退休", "旅行"), x: desktopX(20), y: 100 },
      ],
      660,
    );
    assert.equal(buttons.length, 2);
    assert.deepEqual(buttons.map((b) => b.label), ["🌟 結婚", "🌟 退休、旅行"]);
    assert.equal(buttons[1].ariaLabel, "第 20 年的人生事件：退休、旅行。按一下到這個事件的設定");
    assert.deepEqual(buttons.map((b) => b.align), ["start", "center"]);
  });

  test("near the top edge the label goes below; near the sides it aligns inwards", () => {
    const [top] = layoutMarkerButtons([{ marker: marker(15, "A"), x: 300, y: 40 }], 600);
    assert.equal(top.below, true);
    assert.equal(top.align, "center");
    const [right] = layoutMarkerButtons([{ marker: marker(29, "B"), x: 580, y: 200 }], 600);
    assert.equal(right.below, false);
    assert.equal(right.align, "end");
  });

  // 易讀標準：可點的東西 ≥ 44px，彼此間距 ≥ 8px。各種寬度、各種事件組合下，任兩顆按鈕的中心都至少相距 52px，
  // 每個事件都在某一顆按鈕裡，看得到的名稱標籤也不會互相重疊。
  test("any two buttons are at least 44px + 8px apart, every event is kept, and shown labels never overlap", () => {
    assert.equal(MARKER_MIN_DISTANCE, MARKER_BUTTON_SIZE + 8);
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const names = ["結婚", "買房", "生小孩", "換車", "Retire early", "出國唸書的學費", "🌟"];
    for (let round = 0; round < 300; round++) {
      const width = 280 + Math.floor(random() * 700);
      const years = 10 + Math.floor(random() * 60);
      const perYear = (width - 80) / years;
      const count = 1 + Math.floor(random() * 12);
      const chosen = new Set<number>();
      while (chosen.size < Math.min(count, years)) chosen.add(1 + Math.floor(random() * years));
      const points: MarkerPoint[] = [...chosen].map((year) => ({
        marker: marker(year, names[Math.floor(random() * names.length)]),
        x: 60 + year * perYear,
        y: 20 + random() * 300,
      }));
      const buttons = layoutMarkerButtons(points, width);
      for (let i = 1; i < buttons.length; i++) {
        assert.ok(buttons[i].x - buttons[i - 1].x >= MARKER_MIN_DISTANCE, `round ${round}：按鈕相距 ${buttons[i].x - buttons[i - 1].x}px`);
      }
      assert.deepEqual(
        buttons.flatMap((b) => b.markers.map((m) => m.year)).sort((a, b) => a - b),
        [...chosen].sort((a, b) => a - b),
        `round ${round}：每個事件都要在某一顆按鈕裡`,
      );
      const shown = buttons.filter((b) => b.label !== null).map((b) => markerLabelExtent(b.label as string, b.x, b.align));
      for (let i = 1; i < shown.length; i++) {
        assert.ok(shown[i][0] >= shown[i - 1][1] + MARKER_LABEL_GAP, `round ${round}：標籤重疊`);
      }
    }
  });

  test("a crowded row keeps every button but shows only 🌟, or nothing, where the full name would collide", () => {
    // 手機上相隔 8 年（約 58px）：按鈕各自一顆，但長名稱放不下
    const points: MarkerPoint[] = [3, 11, 19, 27].map((year) => ({ marker: marker(year, "出國唸書的學費"), x: phoneX(year), y: 200 }));
    const buttons = layoutMarkerButtons(points, 303);
    assert.equal(buttons.length, 4);
    assert.deepEqual(buttons.map((b) => b.label), ["🌟 出國唸書的學費", null, "🌟", "🌟"]);
    // 名稱沒顯示的按鈕，螢幕閱讀器照樣聽得到
    assert.equal(buttons[1].ariaLabel, "第 11 年的人生事件：出國唸書的學費。按一下到這個事件的設定");
  });
});
