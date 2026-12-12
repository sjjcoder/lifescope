// LifeScope — 複利試算核心邏輯
// 所有基礎運算放前端（公開數學公式，不怕抄）

export interface CustomEvent {
  year: number;
  name: string;
  amount: number;
  type?: "one-time" | "interruption";
  duration?: number;
  isInsurable?: boolean;
}

/**
 * 這個事件在第 year 年有沒有發生（calculateProjection 與圖表的「用表格看」共用同一個規則）：
 * 1. 單次事件：year === 當年
 * 2. 收入中斷型事件：年份落在 [year, year + duration - 1] 之間
 */
export function isEventActiveInYear(e: Pick<CustomEvent, "year" | "type" | "duration">, year: number): boolean {
  if (!e.type || e.type === "one-time") {
    return e.year === year;
  } else if (e.type === "interruption") {
    const duration = e.duration || 1;
    return year >= e.year && year < e.year + duration;
  }
  return false;
}

export interface BasicParams {
  currentAssets: number;      // 現有資產 (TWD)
  monthlyIncome: number;      // 月收入
  monthlyExpense: number;     // 月支出
  monthlyInvestment: number;  // 月投資額
  annualReturn: number;       // 年化報酬率 (%)
  investmentYears: number;    // 投資年數
  inflationRate: number;      // 通膨率 (%)
  salaryGrowthRate: number;   // 年調薪幅度 (%)
  leverageAmount?: number;    // 借貸本金 (預設 0)
  leverageRate?: number;      // 借貸年利率 (%)
  leverageYears?: number;     // 借貸年限
  leverageRecurYears?: number; // 自動續借頻率 (年, 0 代表不續借)
  isEventsEnabled?: boolean;   // 是否開啟人生重大事件
  customEvents?: CustomEvent[]; // 人生重大事件
  frictionRate?: number;       // 交易與稅務摩擦損耗年利率 (%)
  isInsuranceEnabled?: boolean; // 是否配置風險防禦保險
  insurancePremium?: number;   // 每月保費 (元)
  isBankerEnabled?: boolean;   // 是否開啟理專進階建議設定
}

export interface HousingParams {
  initialCapital: number;     // 初始總資金 (用來付頭期款，剩下的投資)
  housePrice: number;         // 房價
  downPaymentPercent: number; // 頭期款 (%)
  loanRate: number;           // 房貸年利率 (%)
  loanYears: number;          // 貸款年數
  monthlyRent: number;        // 月租金
  rentIncreaseRate: number;   // 年租金漲幅 (%)
  investReturn: number;       // 投資年化報酬率 (%)
  maintenanceRate: number;    // 房屋年維護成本 (% of house price)
  houseAppreciationRate: number; // 房價年漲幅 (%)
  yearsToCompare: number;     // 比較年數
  graceYears?: number;         // 房貸寬限期 (年)
}

export interface YearlyData {
  year: number;
  assets: number;         // 淨資產 (Net Worth)
  realAssets: number;     // 通膨調整後淨資產
  invested: number;       // 累計投入本金
  returns: number;        // 累計報酬
  portfolioValue?: number; // 投資帳戶總市值 (含借款)
  loanBalance?: number;    // 尚未還清之借貸本金
  eventImpact?: number;    // 當年發生的人生事件金額加總
}

export interface HousingCompareData {
  year: number;
  rentNetWorth: number;    // 租屋方案淨資產
  buyNetWorth: number;     // 買房方案淨資產
  rentCumCost: number;     // 租屋方案累計住居成本
  buyCumCost: number;      // 買房方案累計住居成本
}

export interface LifeStage {
  endYear: number;
  familySize: number; // 1-6 人
}

export const FAMILY_MULTIPLIERS: Record<number, number> = {
  1: 1.0, 2: 1.6, 3: 2.2, 4: 2.8, 5: 3.4, 6: 4.0
};

function getFamilyMultiplier(year: number, lifeStages?: LifeStage[]): number {
  if (!lifeStages || lifeStages.length === 0) return 1.0;
  for (const stage of lifeStages) {
    if (year <= stage.endYear) return FAMILY_MULTIPLIERS[stage.familySize] || 1.0;
  }
  return FAMILY_MULTIPLIERS[lifeStages[lifeStages.length - 1]?.familySize] || 1.0;
}

/**
 * 「年化報酬率」轉每月複利利率（有效利率）：(1+r)^(1/12)-1。
 * 這樣每月複利 12 次後剛好等於使用者輸入的年化數字，也與蒙地卡羅引擎的年頻率一致。
 * ⚠️ 貸款/房貸不要用這個：台灣銀行牌告的是名目年利率，月利率就是 年利率/12。
 *
 * 規則：年化 -100% 以下一律當成 -100%（投資最多賠光本金），回傳 -1。
 * 1 + r 是負數時開 12 次方根沒有意義，不夾限會得到 NaN，整條資產曲線跟著變 NaN。
 * 蒙地卡羅的年報酬最低就是 -100%（崩盤幅度上限 100%），所以這條規則不會改變它的結果。
 */
export function annualToMonthlyRate(annualPct: number): number {
  if (annualPct <= -100) return -1;
  return Math.pow(1 + annualPct / 100, 1 / 12) - 1;
}

/** 一串數字（整數部分）每三位加一個逗號 */
function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * 千分位（不依賴瀏覽器語系設定，Node 測試與瀏覽器輸出一致）。
 * 整數部分用 BigInt 轉成字串：String(1e21) 是 "1e+21"，以前插完逗號會變成「1e+21 兆元」「9.999,999…e+24 億」。
 * BigInt(NaN／Infinity) 會丟錯，所以不是有限數時照舊用 String（NaN、Infinity 原樣顯示）。
 * 放在這裡（最底層的模組）而不是 mcSummary.ts：formatTWD 也要用，mcSummary.ts 又匯入這個檔，放那邊會互相匯入。
 */
export function groupThousands(n: number): string {
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const digits = Number.isFinite(abs) ? BigInt(Math.trunc(abs)).toString() : String(abs);
  return sign + groupDigits(digits);
}

/**
 * value（≥ 0）四捨五入到 decimals 位小數，整數部分加千分位。
 * toFixed 在 10^21 以上會回傳科學記號（"3.884527967770364e+22"）；這麼大的 double 本來就是整數，改用 BigInt 寫出整數。
 */
function fixedWithGrouping(value: number, decimals: number): string {
  const text = value.toFixed(decimals);
  if (/e/i.test(text)) return `${groupThousands(value)}${decimals > 0 ? `.${"0".repeat(decimals)}` : ""}`;
  const [whole, fraction] = text.split(".");
  return fraction === undefined ? groupDigits(whole) : `${groupDigits(whole)}.${fraction}`;
}

/**
 * 格式化金額為台幣格式（統計卡、圖表摘要、1,000 種未來試算的結果）：
 * 1 億以上「2.13 億」，1 萬以上「2,134.8 萬」，其他「5,000」。整數部分加千分位，不是有限數時是「—」。
 * 曾經的問題：用 toFixed 與 toLocaleString。數字框沒有分欄位的上限時，投資報酬率打 200% 會讓淨資產到 3.9e30 元，
 * 統計卡與圖表摘要寫「3.884527967770364e+22 億」；1 兆以上也沒有千分位（「63744667458733.54 億」）。
 */
export function formatTWD(amount: number): string {
  if (!Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  if (abs < 0.5) return "0"; // 避免 Math.round(-0.4) 顯示成 "-0"
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1e8) return `${sign}${fixedWithGrouping(abs / 1e8, 2)} 億`;
  if (abs >= 1e4) return `${sign}${fixedWithGrouping(abs / 1e4, 1)} 萬`;
  return `${sign}${groupThousands(Math.round(abs))}`;
}

// 格式化完整數字（帶千分位）
export function formatNumber(num: number): string {
  return Math.round(num).toLocaleString('zh-TW');
}

/**
 * 月利率低於這個數字時，本息攤還改用 0% 的算法（本金 ÷ 月數）。
 * 曾經的問題：信貸利率的下限改成 0% 以後，手改過的劇本或參數檔可以帶進 1e-14% 這種極小的正利率。
 * 1 + 月利率在浮點數裡等於 1，(1 + r)^n − 1 是 0，年金公式除以 0 變成 Infinity（Python 版直接 ZeroDivisionError）；
 * 再大一點（例如月利率 1e-15）分母不是 0，但 1 + r 已經被捨入，算出來差一成。
 * 月利率 1e-9 時，年金公式的捨入誤差與「當成 0%」的誤差都在一千萬分之一左右，所以從這裡切換。
 * 換成年利率約 0.0000012%，輸入框（每格 0.1%）打不出來，只有手改過的資料會遇到。
 * lib/montecarlo.ts 與 backend/report/engine.py 用同一個數字（tests 比對三邊）。
 */
export const MIN_AMORTIZING_MONTHLY_RATE = 1e-9;

/**
 * 試算信貸/房貸每月本息攤還金額
 * 採用等額本息攤還法；利率 0%（或小到算不出正常結果，見 MIN_AMORTIZING_MONTHLY_RATE）時只還本金
 */
export function calculateMonthlyLoanPayment(principal: number, annualRate: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  const monthlyRate = annualRate / 100 / 12;
  const totalMonths = years * 12;
  if (!(monthlyRate >= MIN_AMORTIZING_MONTHLY_RATE)) return principal / totalMonths;

  // P * r * (1+r)^n / ((1+r)^n - 1)
  const power = Math.pow(1 + monthlyRate, totalMonths);
  return principal * monthlyRate * power / (power - 1);
}

/**
 * 基礎複利試算
 * 每月投入固定金額，以年化報酬率複利成長
 */
export function calculateProjection(params: BasicParams): YearlyData[] {
  const {
    currentAssets,
    monthlyInvestment,
    annualReturn,
    investmentYears,
    inflationRate,
    salaryGrowthRate = 0,
    leverageAmount = 0,
    leverageRate = 0,
    leverageYears = 0,
    leverageRecurYears = 0,
    isEventsEnabled = false,
    customEvents = [],
    frictionRate = 0,
    isInsuranceEnabled = false,
    insurancePremium = 0,
    isBankerEnabled = false,
  } = params;

  // 投資年化報酬率扣除摩擦損耗 (僅在理專建議開啟時生效)
  const actualFriction = isBankerEnabled ? frictionRate : 0;
  const effectiveReturn = Math.max(0, annualReturn - actualFriction);
  const monthlyRate = annualToMonthlyRate(effectiveReturn);
  const data: YearlyData[] = [];

  // 沒有還款年限的借款等於白拿本金，視為未啟用槓桿
  const loanPrincipal = leverageYears > 0 ? leverageAmount : 0;
  const loanMonthlyRate = leverageRate / 100 / 12;

  // 借貸邏輯：期初資產增加
  let assets = currentAssets + loanPrincipal;
  let totalInvested = currentAssets; // 本金不含借款

  // 預算每月還款額 (等額本息)
  const monthlyLoanPayment = calculateMonthlyLoanPayment(loanPrincipal, leverageRate, leverageYears);

  // 記錄剩餘貸款本金 (逐月攤還，用於扣除淨資產)
  let remainingLoan = loanPrincipal;

  data.push({
    year: 0,
    assets: Math.round(assets - remainingLoan), // 圖表顯示真實淨資產
    realAssets: Math.round(assets - remainingLoan),
    invested: Math.round(totalInvested),
    returns: 0,
    portfolioValue: Math.round(assets),
    loanBalance: Math.round(remainingLoan),
    eventImpact: 0,
  });

  for (let year = 1; year <= investmentYears; year++) {
    // 檢查是否觸發「借新還舊」
    const isRecurYear = leverageRecurYears > 0 && year > 1 && (year - 1) % leverageRecurYears === 0;
    if (isRecurYear && loanPrincipal > 0 && remainingLoan < loanPrincipal) {
      const refillAmount = loanPrincipal - remainingLoan;
      assets += refillAmount; // 借出來的錢投入市場
      remainingLoan = loanPrincipal; // 債務回到初始值
    }

    const salaryFactor = Math.pow(1 + salaryGrowthRate / 100, year - 1);
    const adjustedInvestment = monthlyInvestment * salaryFactor;

    // 保費作為必需性現金支出，按月扣除 (僅在理專建議與保險均開啟時生效)
    const monthlyInsuranceDeduction = (isBankerEnabled && isInsuranceEnabled) ? insurancePremium : 0;

    for (let month = 0; month < 12; month++) {
      // 只有還有欠款時才扣本息；最後一期只還剩餘本金，避免多扣（也修正續借頻率 > 貸款年限時的幻影支出）
      let loanPayment = 0;
      if (remainingLoan > 0) {
        const interest = remainingLoan * loanMonthlyRate;
        const principalPaid = Math.min(Math.max(0, monthlyLoanPayment - interest), remainingLoan);
        loanPayment = interest + principalPaid;
        remainingLoan -= principalPaid;
      }

      // 每月資產增長 = 先計算本月投資報酬，再加入(或扣除)現金流（含保費、貸款本息）
      assets = assets * (1 + monthlyRate) + adjustedInvestment - loanPayment - monthlyInsuranceDeduction;
      totalInvested += adjustedInvestment;
    }

    // 計算當年發生的事件
    let eventTotal = 0;
    if (isEventsEnabled) {
      const activeEvents = customEvents.filter(e => isEventActiveInYear(e, year));

      for (const ev of activeEvents) {
        let impact = ev.amount;

        // 若屬於收入中斷型事件，且使用者啟用了理專建議與保險防護罩，且該事件為可保險項目：
        if (ev.type === "interruption" && isBankerEnabled && isInsuranceEnabled && ev.isInsurable) {
          // 保險理賠覆蓋：淨損失歸零
          impact = 0;
        }
        eventTotal += impact;
      }

      // 一次性加入/扣除資產與投入本金
      assets += eventTotal;
      totalInvested += eventTotal;
    }

    const discountFactor = Math.pow(1 + inflationRate / 100, year);
    const netAssets = assets - remainingLoan; // 扣除未償還的負債

    data.push({
      year,
      assets: Math.round(netAssets),
      realAssets: Math.round(netAssets / discountFactor),
      invested: Math.round(totalInvested),
      returns: Math.round(netAssets - totalInvested),
      portfolioValue: Math.round(assets),
      loanBalance: Math.round(remainingLoan),
      eventImpact: eventTotal,
    });
  }

  return data;
}

/**
 * 計算每月房貸還款額（等額本息）
 * PMT = P × r(1+r)^n / ((1+r)^n - 1)
 */
export function calculateMonthlyMortgage(principal: number, annualRate: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  const r = annualRate / 100 / 12;
  const n = years * 12;
  if (!(r >= MIN_AMORTIZING_MONTHLY_RATE)) return principal / n; // 0% 或小到年金公式會除以 0（見 MIN_AMORTIZING_MONTHLY_RATE）
  return principal * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

/**
 * 計算剩餘房貸餘額
 */
function remainingLoanBalance(principal: number, annualRate: number, totalYears: number, yearsPaid: number): number {
  const r = annualRate / 100 / 12;
  const n = totalYears * 12;
  const p = yearsPaid * 12;
  if (!(r >= MIN_AMORTIZING_MONTHLY_RATE)) return principal * (1 - p / n); // 0% 或小到年金公式會除以 0
  const factor1 = Math.pow(1 + r, n);
  const factor2 = Math.pow(1 + r, p);
  return principal * (factor1 - factor2) / (factor1 - 1);
}

/**
 * 試算實際採用的房貸寬限期（整數年）：介於 0 到「貸款年限 − 1」之間。
 * 寬限期只付利息、不還本金，至少要留 1 年攤還；不然寬限期一結束貸款就到期，
 * 整筆本金會從試算裡憑空消失（買房淨資產多出一整筆房貸）。
 * HousingTab 與試算結果的「每月房貸」也用這個數字，畫面和計算才會一致。
 */
export function effectiveGraceYears(loanYears: number, graceYears = 0): number {
  const limit = loanYears - 1;
  if (!(graceYears > 0) || !(limit > 0)) return 0; // 也擋掉 NaN
  return Math.floor(Math.min(graceYears, limit));
}

/**
 * 租屋 vs 買房 淨資產比較
 */
export function calculateHousingCompare(params: HousingParams): HousingCompareData[] {
  const {
    initialCapital,
    housePrice,
    downPaymentPercent,
    loanRate,
    loanYears,
    monthlyRent,
    rentIncreaseRate,
    investReturn,
    maintenanceRate,
    houseAppreciationRate,
    yearsToCompare,
  } = params;
  const graceYears = effectiveGraceYears(loanYears, params.graceYears);

  const downPayment = housePrice * (downPaymentPercent / 100);
  const loanAmount = housePrice - downPayment;

  // 計算寬限期後的賸餘還款年限與每月還款額 (賸餘年限等額本息攤還)
  const remainingYearsAfterGrace = Math.max(1, loanYears - graceYears);
  const monthlyMortgageAfterGrace = calculateMonthlyMortgage(loanAmount, loanRate, remainingYearsAfterGrace);
  
  // 寬限期內每月僅付利息
  const monthlyInterestOnlyPayment = loanAmount * (loanRate / 100 / 12);
  
  const monthlyInvestRate = annualToMonthlyRate(investReturn);

  const data: HousingCompareData[] = [];

  // --- 租屋方案 ---
  let rentInvestAssets = initialCapital; // 租屋者將全部初始資金投入市場
  let rentCumCost = 0;
  let currentRent = monthlyRent;

  // --- 買房方案 ---
  let buyExtraInvestAssets = initialCapital - downPayment; // 買房者用掉頭期款，剩下投資
  let buyCumCost = downPayment; 
  let currentHouseValue = housePrice;

  // Year 0
  data.push({
    year: 0,
    rentNetWorth: Math.round(rentInvestAssets),
    buyNetWorth: Math.round(currentHouseValue + buyExtraInvestAssets - loanAmount), // 等於 initialCapital
    rentCumCost: 0,
    buyCumCost: Math.round(downPayment),
  });

  for (let year = 1; year <= yearsToCompare; year++) {
    // 稅金與修繕基金隨當年房屋市值成長，而不是永遠用購入價（否則 50 年下來會系統性偏向買房）
    const yearlyMaintenance = currentHouseValue * (maintenanceRate / 100);

    for (let month = 0; month < 12; month++) {
      // 核心公平對比邏輯：確保兩者每月拿出口袋的現金流(支出+存款)完全一樣
      let buyMonthlyMortgage = 0;
      if (year <= graceYears) {
        buyMonthlyMortgage = monthlyInterestOnlyPayment; // 寬限期內付息
      } else if (year <= loanYears) {
        buyMonthlyMortgage = monthlyMortgageAfterGrace; // 寬限期外攤還本息
      }
      
      const buyMonthlyCost = buyMonthlyMortgage + (yearlyMaintenance / 12);
      const rentMonthlyCost = currentRent;
      
      const monthlyBudget = Math.max(buyMonthlyCost, rentMonthlyCost);
      const buyExtraCash = monthlyBudget - buyMonthlyCost;
      const rentExtraCash = monthlyBudget - rentMonthlyCost;

      rentInvestAssets = rentInvestAssets * (1 + monthlyInvestRate) + rentExtraCash;
      rentCumCost += rentMonthlyCost;

      buyExtraInvestAssets = buyExtraInvestAssets * (1 + monthlyInvestRate) + buyExtraCash;
      buyCumCost += buyMonthlyCost;
    }

    // 租金與房價上漲
    currentRent = currentRent * (1 + rentIncreaseRate / 100);
    currentHouseValue = currentHouseValue * (1 + houseAppreciationRate / 100);

    // 寬限期內本金不減少，否則正常還款
    let remainingLoan = 0;
    if (year <= graceYears) {
      remainingLoan = loanAmount;
    } else if (year < loanYears) {
      remainingLoan = remainingLoanBalance(loanAmount, loanRate, remainingYearsAfterGrace, year - graceYears);
    } else {
      remainingLoan = 0;
    }

    const buyNetWorth = currentHouseValue + buyExtraInvestAssets - remainingLoan;
    const rentNetWorth = rentInvestAssets;

    data.push({
      year,
      rentNetWorth: Math.round(rentNetWorth),
      buyNetWorth: Math.round(buyNetWorth),
      rentCumCost: Math.round(rentCumCost),
      buyCumCost: Math.round(buyCumCost),
    });
  }

  return data;
}

/**
 * 計算達成財務自由所需年數
 * 財務自由 = 資產 × 4% 被動收入 >= 年支出
 * 回傳 0 代表「現在就已經達成」（第 0 年、也就是今天的淨資產就夠）；100 年內都達不到回傳 null。
 */
export function calculateFIREAge(params: BasicParams, lifeStages: LifeStage[] = []): number | null {
  const { monthlyExpense, inflationRate } = params;
  const yearlyExpense = monthlyExpense * 12;

  // 直接重用主投影（含槓桿、摩擦、保費、人生事件），確保「幾年後財務自由」與旁邊的資產曲線是同一套模型
  const path = calculateProjection({ ...params, investmentYears: 100 });
  for (const point of path) {
    // 從第 0 年（今天）開始檢查：已經達成的人要看到「現在就可以」，而不是「1 年後」
    // 4% 法則：年被動收入 = 淨資產 × 4%，考慮通膨 × 家庭規模乘數
    const familyMult = getFamilyMultiplier(point.year, lifeStages);
    const adjustedExpense = yearlyExpense * familyMult * Math.pow(1 + inflationRate / 100, point.year);
    if (point.assets * 0.04 >= adjustedExpense) {
      return point.year;
    }
  }
  return null; // 100 年內無法達成
}

export interface MCOverlayEvent {
  year: number;
  drop: number;
}

export interface MCParams {
  phase: "accumulation" | "decumulation";
  volatility: number;
  isScenarioEnabled: boolean;
  scenarioId: string;
  blackSwanYear: number;
  blackSwanDrop: number;
  isJumpEnabled: boolean;
  jumpProbability: number;
  jumpImpact: number;
  isDynamic: boolean;
  dynamicRatio: number;
}

export interface MCResult {
  successRate: number;
  medianEndingWealth: number;
  percentilePaths: {
    year: number;
    p90: number;
    p75: number;
    p50: number;
    p25: number;
    p10: number;
  }[];
}

/**
 * 目標回推共用引擎：現有資產 + 每月投入（隨年調薪成長）以「年化報酬率」複利 N 個月後的終值。
 * 複利慣例與 calculateProjection 相同（有效月利率、月初投入），因此「照目前步調」曲線會與複利試算分頁對得起來。
 * 刻意不含槓桿／摩擦／保費／人生事件——那些屬於複利試算的進階設定，目標回推維持單純。
 */
export function projectGoalFutureValue(
  initialAssets: number,
  monthlyInvestment: number,
  annualReturn: number,
  months: number,
  salaryGrowthRate = 0
): number {
  const r = annualToMonthlyRate(annualReturn);
  let assets = initialAssets;
  for (let m = 0; m < months; m++) {
    const contribution = monthlyInvestment * Math.pow(1 + salaryGrowthRate / 100, Math.floor(m / 12));
    assets = assets * (1 + r) + contribution;
  }
  return assets;
}

const MAX_GOAL_YEARS = 100;

/**
 * 逆向計算：在特定預期報酬下，要達成目標資產，第一年每月需要投資多少元（之後隨調薪成長）。
 * 終值對「每月投入」是線性的：FV = FV(只有本金) + 月投入 × FV(每月投 1 元)，直接解出，不需搜尋。
 */
export function calculateRequiredMonthlyInvestment(
  targetAssets: number,
  years: number,
  annualReturn: number,
  initialAssets: number,
  salaryGrowthRate = 0
): number {
  if (years <= 0) return 0;
  const months = years * 12;
  const fromPrincipal = projectGoalFutureValue(initialAssets, 0, annualReturn, months, salaryGrowthRate);
  if (fromPrincipal >= targetAssets) return 0; // 初始資產自己複利就夠了
  const perUnit = projectGoalFutureValue(0, 1, annualReturn, months, salaryGrowthRate);
  return Math.round((targetAssets - fromPrincipal) / perUnit);
}

/**
 * 逆向計算：在固定每月投資與現有資產下，要達成目標資產，需要的年化報酬率 (%)
 * 透過二分搜尋法逼近求解；連 100% 年化都達不到時回傳 null（UI 顯示「目標過高」）。
 */
export function calculateRequiredReturn(
  targetAssets: number,
  years: number,
  monthlyInvestment: number,
  initialAssets: number,
  salaryGrowthRate = 0
): number | null {
  if (years <= 0) return null;
  const months = years * 12;
  const fvAt = (annualPct: number) =>
    projectGoalFutureValue(initialAssets, monthlyInvestment, annualPct, months, salaryGrowthRate);

  if (fvAt(0) >= targetAssets) return 0; // 0% 報酬就夠了
  if (fvAt(100) < targetAssets) return null; // 100% 年化都不夠 → 目標不可達

  let low = 0;
  let high = 100;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    const fv = fvAt(mid);
    if (Math.abs(fv - targetAssets) < 100) return Math.round(mid * 100) / 100; // 誤差小於 100 元即可
    if (fv > targetAssets) high = mid;
    else low = mid;
  }
  return Math.round(((low + high) / 2) * 100) / 100;
}

/**
 * 逆向計算：在固定每月投資、報酬率與現有資產下，要達成目標資產需要幾年
 * 對「月數」做整數二分搜尋，找出第一個達標的月份；100 年內仍達不到則回傳 null
 */
export function calculateRequiredYears(
  targetAssets: number,
  monthlyInvestment: number,
  annualReturn: number,
  initialAssets: number,
  salaryGrowthRate = 0
): number | null {
  if (initialAssets >= targetAssets) return 0;
  const fvAt = (months: number) =>
    projectGoalFutureValue(initialAssets, monthlyInvestment, annualReturn, months, salaryGrowthRate);

  let low = 0;
  let high = MAX_GOAL_YEARS * 12;
  if (fvAt(high) < targetAssets) return null; // 100 年內都不夠，視為無法達成

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (fvAt(mid) >= targetAssets) high = mid;
    else low = mid + 1;
  }
  return Math.round((low / 12) * 10) / 10;
}


