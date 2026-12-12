// lib/calculator.ts（複利試算、房貸、租屋或買房、提早退休、目標回推）測試。執行：npm test
//
// 複利慣例（見 lib/calculator.ts 的 annualToMonthlyRate）：
// - 投資報酬：有效月利率 (1+r)^(1/12)-1，每月複利 12 次剛好等於輸入的年化數字。
// - 貸款／房貸：名目年利率 / 12（台灣銀行牌告的是名目年利率）。
// 稽核清單 3.1 的三個邊界問題（#3 寬限期、#11① 報酬低於 -100%、#11③ 已經財務自由）已修好，
// 原本標成 todo 的測試都改成正式檢查。
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  annualToMonthlyRate,
  calculateFIREAge,
  calculateHousingCompare,
  calculateMonthlyLoanPayment,
  calculateMonthlyMortgage,
  calculateProjection,
  calculateRequiredMonthlyInvestment,
  calculateRequiredReturn,
  calculateRequiredYears,
  effectiveGraceYears,
  formatTWD,
  MIN_AMORTIZING_MONTHLY_RATE,
  projectGoalFutureValue,
  type BasicParams,
  type HousingParams,
} from "../lib/calculator.ts";
import { DEFAULT_BASIC_PARAMS, DEFAULT_HOUSING_PARAMS } from "../lib/defaults.ts";

function assertClose(actual: number, expected: number, tolerance: number, message?: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message ?? ""} expected ${expected} ± ${tolerance}, got ${actual}`.trim(),
  );
}

describe("annualToMonthlyRate（投資報酬用的有效月利率）", () => {
  test("每月複利 12 次剛好等於輸入的年化報酬", () => {
    for (const pct of [7, 5, 2.5, 12, 30]) {
      const monthly = annualToMonthlyRate(pct);
      assertClose(Math.pow(1 + monthly, 12), 1 + pct / 100, 1e-12, `${pct}%`);
    }
  });

  test("不是名目利率 ÷ 12：年化 12% 的月利率小於 1%", () => {
    const monthly = annualToMonthlyRate(12);
    assert.ok(monthly < 0.01);
    assertClose(monthly, 0.009488793, 1e-9);
  });

  test("0% 就是 0", () => {
    assert.equal(annualToMonthlyRate(0), 0);
  });

  test("負報酬：月利率是負的，12 個月後剛好跌到輸入的幅度", () => {
    const monthly = annualToMonthlyRate(-20);
    assert.ok(monthly < 0);
    assertClose(Math.pow(1 + monthly, 12), 0.8, 1e-12);
    assert.equal(annualToMonthlyRate(-100), -1);
  });

  test("年化 -100% 以下一律當成 -100%（最多賠光本金）：回傳 -1，而不是 NaN", () => {
    assert.equal(annualToMonthlyRate(-150), -1);
    assert.equal(annualToMonthlyRate(-1000), -1);
    assert.equal(annualToMonthlyRate(Number.NEGATIVE_INFINITY), -1);
  });

  test("用到它的試算不會因為極端負報酬變成 NaN", () => {
    // 目標回推：報酬 -150% 時本金第一個月就歸零，之後只剩最後一期投入
    assert.equal(projectGoalFutureValue(1_000_000, 10_000, -150, 12), 10_000);
    const housing = calculateHousingCompare({
      initialCapital: 5_000_000, housePrice: 10_000_000, downPaymentPercent: 20, loanRate: 2, loanYears: 20,
      monthlyRent: 20_000, rentIncreaseRate: 0, investReturn: -150, maintenanceRate: 1, houseAppreciationRate: 0,
      yearsToCompare: 5,
    });
    for (const row of housing) {
      assert.ok(Number.isFinite(row.rentNetWorth) && Number.isFinite(row.buyNetWorth), `第 ${row.year} 年`);
    }
  });
});

describe("calculateMonthlyLoanPayment／calculateMonthlyMortgage（等額本息，名目年利率 ÷ 12）", () => {
  test("100 萬、年利率 2.4%、20 年：每月約 5,250 元", () => {
    assertClose(calculateMonthlyLoanPayment(1_000_000, 2.4, 20), 5250.45, 0.01);
    assertClose(calculateMonthlyMortgage(1_000_000, 2.4, 20), 5250.45, 0.01);
  });

  test("用名目月利率逐月攤還，最後一期剛好還清", () => {
    for (const [principal, rate, years] of [
      [8_000_000, 2.185, 30],
      [500_000, 6.5, 7],
      [1_000_000, 2.4, 20],
    ] as const) {
      const payment = calculateMonthlyLoanPayment(principal, rate, years);
      assertClose(calculateMonthlyMortgage(principal, rate, years), payment, 1e-6, "兩個函式算法一致");
      let balance = principal;
      for (let m = 0; m < years * 12; m++) balance = balance * (1 + rate / 100 / 12) - payment;
      assertClose(balance, 0, 1e-4, `${principal} @ ${rate}% × ${years}y`);
    }
  });

  test("年利率 0%：本金平均分攤", () => {
    assert.equal(calculateMonthlyLoanPayment(1_200_000, 0, 10), 10_000);
    assert.equal(calculateMonthlyMortgage(1_200_000, 0, 10), 10_000);
  });

  test("沒有本金或沒有年限：每月 0 元", () => {
    assert.equal(calculateMonthlyLoanPayment(0, 2, 10), 0);
    assert.equal(calculateMonthlyLoanPayment(1_000_000, 2, 0), 0);
    assert.equal(calculateMonthlyMortgage(0, 2, 10), 0);
    assert.equal(calculateMonthlyMortgage(1_000_000, 2, 0), 0);
  });
});

describe("calculateHousingCompare（租屋或買房）", () => {
  // 所有利率、漲幅、維護費都設 0，結果全是加減法，可以用手算核對
  const ZERO_RATES: HousingParams = {
    initialCapital: 5_000_000,
    housePrice: 10_000_000,
    downPaymentPercent: 20,
    loanRate: 0,
    loanYears: 20,
    monthlyRent: 20_000,
    rentIncreaseRate: 0,
    investReturn: 0,
    maintenanceRate: 0,
    houseAppreciationRate: 0,
    yearsToCompare: 30,
  };

  // 沒有利息、沒有漲跌時：買房每月付的錢全部變成房子的淨值，租屋每月付的房租就是花掉了。
  // 兩邊每月拿出的現金一樣多，所以每一年都應該有「買房淨資產 = 租屋淨資產 + 累計房租」。
  function assertPrincipalAccounting(data: ReturnType<typeof calculateHousingCompare>) {
    for (const row of data) {
      assertClose(row.buyNetWorth, row.rentNetWorth + row.rentCumCost, 2, `第 ${row.year} 年`);
    }
  }

  test("第 0 年兩邊淨資產都等於初始資金，資料有 0～N 年", () => {
    const data = calculateHousingCompare(ZERO_RATES);
    assert.equal(data.length, ZERO_RATES.yearsToCompare + 1);
    assert.deepEqual(data[0], { year: 0, rentNetWorth: 5_000_000, buyNetWorth: 5_000_000, rentCumCost: 0, buyCumCost: 2_000_000 });
  });

  test("沒有寬限期：手算第 1 年", () => {
    const data = calculateHousingCompare(ZERO_RATES);
    // 每月房貸 800 萬 ÷ 240 = 33,333 元，比房租 2 萬高；租屋者每月把差額 13,333 元拿去投資
    assert.equal(data[1].rentNetWorth, 5_160_000);
    assert.equal(data[1].rentCumCost, 240_000);
    // 買房者一年還了 40 萬本金
    assert.equal(data[1].buyNetWorth, 5_400_000);
    assert.equal(data[1].buyCumCost, 2_400_000);
    assertPrincipalAccounting(data);
  });

  test("有寬限期：寬限期內只付利息、本金不減少", () => {
    const withGrace = calculateHousingCompare({ ...ZERO_RATES, loanRate: 2.4, graceYears: 2 });
    // 寬限期每月利息 800 萬 × 0.2% = 16,000 元，比房租低；買房者每月把差額 4,000 元拿去投資
    assert.equal(withGrace[1].buyCumCost, 2_000_000 + 192_000);
    assert.equal(withGrace[1].buyNetWorth, 5_000_000 + 48_000);
    assert.equal(withGrace[2].buyNetWorth, 5_000_000 + 96_000);
    assert.equal(withGrace[1].rentNetWorth, 5_000_000);
  });

  test("有寬限期、利率 0：寬限期後用剩下的年限攤還，最後剛好還清", () => {
    const data = calculateHousingCompare({ ...ZERO_RATES, graceYears: 2 });
    // 寬限期（利率 0，利息也是 0）：本金 800 萬原封不動
    assert.equal(data[1].buyCumCost, 2_000_000);
    // 第 3 年起每月 800 萬 ÷ 216 = 37,037 元
    assertClose(data[3].buyCumCost - data[2].buyCumCost, 12 * (8_000_000 / 216), 1);
    // 第 20 年還完，之後不再付房貸
    assert.equal(data[20].buyCumCost, 10_000_000);
    assert.equal(data[25].buyCumCost, 10_000_000);
    assertPrincipalAccounting(data);
  });

  test("effectiveGraceYears：寬限期取整數年，最多到貸款年限前一年", () => {
    assert.equal(effectiveGraceYears(30, 0), 0);
    assert.equal(effectiveGraceYears(30, 5), 5);
    assert.equal(effectiveGraceYears(10, 10), 9);
    assert.equal(effectiveGraceYears(10, 25), 9);
    assert.equal(effectiveGraceYears(30, 2.7), 2);
    assert.equal(effectiveGraceYears(30, -3), 0);
    assert.equal(effectiveGraceYears(1, 5), 0);
    assert.equal(effectiveGraceYears(30, Number.NaN), 0);
    assert.equal(effectiveGraceYears(30), 0);
  });

  test("寬限期 ≥ 貸款年限時，本金不會憑空消失：最後 1 年把本金還完", () => {
    for (const graceYears of [10, 15]) {
      const data = calculateHousingCompare({ ...ZERO_RATES, loanYears: 10, graceYears });
      assertPrincipalAccounting(data);
      // 照「寬限 9 年」算：前 9 年利率 0，什麼都沒付；第 10 年一年還完 800 萬
      assert.equal(data[9].buyCumCost, 2_000_000, `寬限 ${graceYears} 年`);
      assert.equal(data[10].buyCumCost, 10_000_000, `寬限 ${graceYears} 年`);
      assert.equal(data[11].buyCumCost, 10_000_000, `寬限 ${graceYears} 年`);
      assert.deepEqual(data, calculateHousingCompare({ ...ZERO_RATES, loanYears: 10, graceYears: 9 }));
    }
  });

  test("寬限期 ≥ 貸款年限、有利率：第 10 年照樣把 800 萬本金加利息還完", () => {
    const params = { ...ZERO_RATES, loanRate: 2.4, loanYears: 10 };
    const data = calculateHousingCompare({ ...params, graceYears: 12 });
    assert.deepEqual(data, calculateHousingCompare({ ...params, graceYears: 9 }));
    // 第 10 年用 1 年攤還：12 期本息合計比本金 800 萬多一點點利息
    const paidInYear10 = data[10].buyCumCost - data[9].buyCumCost;
    assertClose(paidInYear10, 12 * calculateMonthlyMortgage(8_000_000, 2.4, 1), 1);
    assert.ok(paidInYear10 > 8_000_000);
  });
});

describe("calculateFIREAge（提早退休：淨資產 × 4% ≥ 當年支出）", () => {
  const SIMPLE: BasicParams = {
    currentAssets: 0,
    monthlyIncome: 150_000,
    monthlyExpense: 40_000,
    monthlyInvestment: 100_000,
    annualReturn: 0,
    investmentYears: 30,
    inflationRate: 0,
    salaryGrowthRate: 0,
  };

  test("手算：每年存 120 萬、年支出 48 萬 → 第 10 年存到 1,200 萬剛好達成", () => {
    assert.equal(calculateFIREAge(SIMPLE), 10);
  });

  test("家裡兩個人，支出乘 1.6 → 要 1,920 萬，第 16 年達成", () => {
    assert.equal(calculateFIREAge(SIMPLE, [{ endYear: 100, familySize: 2 }]), 16);
  });

  test("100 年內都達不到：回傳 null", () => {
    assert.equal(calculateFIREAge({ ...SIMPLE, monthlyInvestment: 1_000, monthlyExpense: 50_000, inflationRate: 2 }), null);
  });

  test("今天的淨資產就已經夠：回傳 0（現在就可以）", () => {
    assert.equal(calculateFIREAge({ ...SIMPLE, currentAssets: 100_000_000, monthlyExpense: 10_000 }), 0);
    // 剛好等於門檻也算達成：年支出 48 萬 ÷ 4% = 1,200 萬
    assert.equal(calculateFIREAge({ ...SIMPLE, currentAssets: 12_000_000 }), 0);
  });

  test("今天差一點、第 1 年才夠：回傳 1", () => {
    assert.equal(calculateFIREAge({ ...SIMPLE, currentAssets: 11_999_999 }), 1);
  });

  test("第 0 年也套用家庭人數：今天一個人夠、兩個人不夠", () => {
    const params: BasicParams = { ...SIMPLE, currentAssets: 12_000_000, monthlyInvestment: 0 };
    assert.equal(calculateFIREAge(params, [{ endYear: 100, familySize: 1 }]), 0);
    assert.equal(calculateFIREAge(params, [{ endYear: 100, familySize: 2 }]), null);
  });

  test("和複利試算的資產曲線一致：回傳的那一年剛好第一次達標", () => {
    const params: BasicParams = { ...SIMPLE, currentAssets: 2_000_000, monthlyInvestment: 30_000, annualReturn: 7, inflationRate: 2, salaryGrowthRate: 1 };
    const fire = calculateFIREAge(params);
    assert.ok(fire !== null && fire > 1);
    const path = calculateProjection({ ...params, investmentYears: fire });
    const expenseAt = (year: number) => params.monthlyExpense * 12 * Math.pow(1.02, year);
    assert.ok(path[fire].assets * 0.04 >= expenseAt(fire));
    assert.ok(path[fire - 1].assets * 0.04 < expenseAt(fire - 1));
  });
});

describe("目標回推（projectGoalFutureValue 與三個反推函式）", () => {
  test("projectGoalFutureValue：報酬 0% 時就是本金加總", () => {
    assert.equal(projectGoalFutureValue(1_000_000, 10_000, 0, 120), 2_200_000);
    // 每年調薪 10%：第 1 年每月 1,000、第 2 年每月 1,100
    assertClose(projectGoalFutureValue(0, 1_000, 0, 24, 10), 25_200, 1e-6);
  });

  test("projectGoalFutureValue：只有本金時，等於年化報酬複利 N 年", () => {
    assertClose(projectGoalFutureValue(1_000_000, 0, 7, 120), 1_000_000 * Math.pow(1.07, 10), 1e-4);
  });

  test("calculateRequiredMonthlyInvestment 反推的月投入，代回去剛好達標", () => {
    const target = 10_000_000;
    const monthly = calculateRequiredMonthlyInvestment(target, 20, 6, 1_000_000, 2);
    const perUnit = projectGoalFutureValue(0, 1, 6, 240, 2);
    // 月投入四捨五入到整數元，誤差最多半元 × perUnit
    assertClose(projectGoalFutureValue(1_000_000, monthly, 6, 240, 2), target, perUnit / 2 + 1e-6);
  });

  test("calculateRequiredMonthlyInvestment：本金自己就夠、或年限 0，回傳 0", () => {
    assert.equal(calculateRequiredMonthlyInvestment(1_000_000, 20, 6, 1_000_000), 0);
    assert.equal(calculateRequiredMonthlyInvestment(10_000_000, 0, 6, 0), 0);
  });

  test("calculateRequiredReturn 反推的報酬率，代回去落在達標的那一格", () => {
    const target = 15_000_000;
    const months = 25 * 12;
    const rate = calculateRequiredReturn(target, 25, 20_000, 1_000_000, 1);
    assert.ok(rate !== null && rate > 0);
    const fv = (pct: number) => projectGoalFutureValue(1_000_000, 20_000, pct, months, 1);
    // 回傳值四捨五入到 0.01%，真正的答案在 ±0.005% 之內
    assert.ok(fv(rate - 0.01) < target, `fv(${rate - 0.01}) 應該還不夠`);
    assert.ok(fv(rate + 0.01) >= target, `fv(${rate + 0.01}) 應該夠了`);
  });

  test("calculateRequiredReturn：0% 就夠回傳 0；100% 都不夠回傳 null", () => {
    assert.equal(calculateRequiredReturn(1_000_000, 10, 10_000, 0), 0);
    assert.equal(calculateRequiredReturn(1e15, 10, 10_000, 0), null);
    assert.equal(calculateRequiredReturn(1_000_000, 0, 10_000, 0), null);
  });

  test("calculateRequiredYears：報酬 0% 時手算", () => {
    assert.equal(calculateRequiredYears(1_200_000, 10_000, 0, 0), 10);
    assert.equal(calculateRequiredYears(1_000_000, 10_000, 0, 1_000_000), 0);
    assert.equal(calculateRequiredYears(1e12, 1_000, 0, 0), null);
  });

  test("calculateRequiredYears 反推的年數，代回去落在達標的那個月附近", () => {
    const target = 8_000_000;
    const years = calculateRequiredYears(target, 25_000, 6, 500_000, 1);
    assert.ok(years !== null && years > 0);
    const fv = (months: number) => projectGoalFutureValue(500_000, 25_000, 6, months, 1);
    // 回傳值四捨五入到 0.1 年（±0.6 個月）
    assert.ok(fv(Math.ceil(years * 12 + 0.6)) >= target);
    assert.ok(fv(Math.floor(years * 12 - 0.6) - 1) < target);
  });

  test("三個反推函式互相一致：照反推的月投入存，需要的年數就是原本的年數", () => {
    const monthly = calculateRequiredMonthlyInvestment(12_000_000, 20, 5, 500_000);
    // 月投入四捨五入到整數元，可能差一個月（0.1 年）；報酬率回傳到 0.01%
    assertClose(calculateRequiredYears(12_000_000, monthly, 5, 500_000) ?? Number.NaN, 20, 0.1 + 1e-9);
    assertClose(calculateRequiredReturn(12_000_000, 20, monthly, 500_000) ?? Number.NaN, 5, 0.01 + 1e-9);
  });
});

// 統計卡、圖表摘要、1,000 種未來試算的結果都用 formatTWD。
// 曾經的問題：用 toFixed 與 toLocaleString。投資報酬率打 200% 時淨資產到 3.9e30 元，統計卡寫「3.884527967770364e+22 億」；
// 1 兆以上也沒有千分位（「63744667458733.54 億」）。
describe("formatTWD (stat cards and chart summaries)", () => {
  test("ordinary amounts keep their format, now with thousands separators", () => {
    assert.equal(formatTWD(0), "0");
    assert.equal(formatTWD(-0.4), "0", "不會變成 -0");
    assert.equal(formatTWD(5000), "5,000");
    assert.equal(formatTWD(-1234), "-1,234");
    assert.equal(formatTWD(15_000), "1.5 萬");
    assert.equal(formatTWD(21_347_917), "2,134.8 萬");
    assert.equal(formatTWD(-21_347_917), "-2,134.8 萬");
    assert.equal(formatTWD(250_000_000), "2.50 億");
    assert.equal(formatTWD(6_374_466_745_873), "63,744.67 億");
  });

  test("huge amounts never show scientific notation", () => {
    for (const huge of [1e20, 1e21, 3.884527967770364e30, 6.078892363352118e58, -1e29, Number.MAX_VALUE]) {
      const text = formatTWD(huge);
      assert.doesNotMatch(text, /e[+-]?\d/i, text);
      assert.match(text, /^-?\d{1,3}(,\d{3})*\.\d{2} 億$/, text);
    }
    assert.equal(formatTWD(1e21), "10,000,000,000,000.00 億");
    assert.equal(formatTWD(3.6e30), "36,000,000,000,000,000,000,000.00 億");
  });

  test("not a number shows a dash, not 非數值 or Infinity", () => {
    assert.equal(formatTWD(Number.NaN), "—");
    assert.equal(formatTWD(Number.POSITIVE_INFINITY), "—");
    assert.equal(formatTWD(Number.NEGATIVE_INFINITY), "—");
  });
});

// 曾經的問題：信貸利率的下限改成 0% 以後，手改過的劇本可以帶進 1e-14% 這種極小的正利率。1 + 月利率在浮點數裡等於 1，
// 年金公式的分母 (1 + r)^n − 1 是 0：每月還款變成 Infinity，第一個月就一次還清。再大一點時分母不是 0，但 1 + r 被捨入，差一成。
// 現在月利率低於 MIN_AMORTIZING_MONTHLY_RATE（1e-9）時照 0% 算（本金 ÷ 月數），lib/montecarlo.ts、backend/report/engine.py 同一個規則。
describe("loans at tiny interest rates", () => {
  const P = 1_000_000;

  test("a rate too small for the annuity formula pays like 0%, never Infinity", () => {
    for (const rate of [1e-14, 1e-13, 1.3e-13, 1e-12, 1e-10, 1e-8]) {
      assert.equal(calculateMonthlyLoanPayment(P, rate, 5), P / 60, `信貸 ${rate}%`);
      assert.equal(calculateMonthlyMortgage(P, rate, 30), P / 360, `房貸 ${rate}%`);
    }
    assert.equal(calculateMonthlyLoanPayment(P, 0, 5), P / 60);
    assert.equal(MIN_AMORTIZING_MONTHLY_RATE, 1e-9);
  });

  test("just above the switch the annuity formula is used, and it stays close to 0%", () => {
    const annualPct = MIN_AMORTIZING_MONTHLY_RATE * 12 * 100 * 2; // 月利率 2e-9
    const payment = calculateMonthlyLoanPayment(P, annualPct, 5);
    assert.notEqual(payment, P / 60);
    assert.ok(Math.abs(payment - P / 60) / (P / 60) < 1e-6, String(payment));
    // 一般的利率不受影響（年金公式）
    const r = 2.5 / 100 / 12;
    const power = Math.pow(1 + r, 84);
    assert.equal(calculateMonthlyLoanPayment(P, 2.5, 7), (P * r * power) / (power - 1));
  });

  test("projections and rent-vs-buy with a tiny rate match 0% to the yuan", () => {
    const base: BasicParams = { ...DEFAULT_BASIC_PARAMS, customEvents: [], leverageAmount: P, leverageYears: 5, leverageRecurYears: 0 };
    const tiny = calculateProjection({ ...base, leverageRate: 1e-14 });
    const zero = calculateProjection({ ...base, leverageRate: 0 });
    for (const [i, row] of tiny.entries()) {
      assert.ok(Number.isFinite(row.assets), `第 ${row.year} 年`);
      assert.ok(Math.abs(row.assets - zero[i].assets) < 1, `第 ${row.year} 年：${row.assets} vs ${zero[i].assets}`);
    }
    const house = { ...DEFAULT_HOUSING_PARAMS, loanRate: 1e-14 };
    const tinyHouse = calculateHousingCompare(house);
    const zeroHouse = calculateHousingCompare({ ...house, loanRate: 0 });
    for (const [i, row] of tinyHouse.entries()) {
      assert.ok(Number.isFinite(row.buyNetWorth) && Math.abs(row.buyNetWorth - zeroHouse[i].buyNetWorth) < 1, `買房第 ${row.year} 年`);
    }
  });
});
