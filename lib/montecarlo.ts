// LifeScope — 蒙地卡羅引擎（瀏覽器版）
//
// 逐段移植 backend/monte_carlo/lambda_function.py 的 run_simulation，放在 Web Worker 裡跑，
// 使用者的財務參數不再離開自己的裝置。對照重點：
//   * 輸入檢查與夾限照 _num：缺欄位才用預設值；非數字、布林、null、NaN/Infinity 一律丟錯；
//     整數欄位向 0 截斷（Python int()，不是 Math.floor）。
//   * 年報酬採對數常態，配對 E[1+r] = 1+μ、Std[r] = σ；跳躍以乘法套用；歷史劇本覆寫當年所有路徑。
//   * 年報酬換月利率一律走 annualToMonthlyRate()（有效月利率 (1+r)^(1/12)-1）；貸款維持名目年利率 / 12。
//   * 每月結算的加減順序、百分位（NumPy 預設線性內插，含 _lerp 在 t >= 0.5 時從右端點回推的寫法）、
//     中位數與四捨五入（Python 的「五成雙」）都照 Python 版，所以波動率 0 時輸出與 Lambda 逐位相同，
//     由 tests/montecarlo.test.ts 對 Python 產生的 fixture 比對。
//   * 亂數：SplitMix32 展開種子 + xoshiro128**，常態分配用 Marsaglia 極座標法。可指定種子重現結果；
//     不指定時用 crypto 亂數。報酬與跳躍各用一條亂數流，開關跳躍不會改變報酬的抽樣（與 NumPy 版先抽整批常態一樣）。
//
// 這個檔案只能用「可抹除」的 TypeScript 語法（不用 enum、namespace、參數屬性），
// 讓 Node 24 可以直接 `node --test` 載入；匯入路徑因此帶 .ts 副檔名。

import { FAMILY_MULTIPLIERS, MIN_AMORTIZING_MONTHLY_RATE, annualToMonthlyRate } from "./calculator.ts";

export const DEFAULT_NUM_SIMULATIONS = 1000;
export const MAX_NUM_SIMULATIONS = 200_000;
export const MAX_YEARS = 100;

export interface PercentilePoint {
  year: number;
  p90: number;
  p75: number;
  p50: number;
  p25: number;
  p10: number;
}

/** 與 Lambda 回應同形狀（app/simulator/page.tsx 的 isMCResult 會再驗一次）。 */
export interface MonteCarloResult {
  successRate: number;
  ruinProbability: number;
  medianEndingWealth: number;
  percentilePaths: PercentilePoint[];
}

export interface SimulationOptions {
  /** 32-bit 無號整數種子；省略時用 crypto 亂數。只給測試與離線比對用。 */
  seed?: number;
  /** 路徑數，預設 1,000（網站固定用預設值）；統計比對測試會用較大的數字。 */
  numSimulations?: number;
}

/** 輸入不合法：對應 Lambda 回 400 的情況。 */
export class SimulationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimulationInputError";
  }
}

type Payload = Record<string, unknown>;

function isPlainObject(value: unknown): value is Payload {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// dict.get(key, default)：只有「沒有這個欄位」才用預設值，明確給 null 仍會進型別檢查（Python 的 None）。
// JS 的 undefined 視同沒有這個欄位：JSON 表達不出 undefined，舊版 fetch 送出前也會把它丟掉。
function getField(obj: Payload, key: string, fallback: unknown): unknown {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) return fallback;
  const value = obj[key];
  return value === undefined ? fallback : value;
}

// _num：取數值欄位並夾在 [lo, hi]。
function num(data: Payload, key: string, fallback: number, lo: number, hi: number, asInt = false): number {
  const value = getField(data, key, fallback);
  if (typeof value !== "number") throw new SimulationInputError(`${key} must be a number`);
  if (!Number.isFinite(value)) throw new SimulationInputError(`${key} must be finite`);
  const casted = asInt ? Math.trunc(value) : value;
  return Math.max(lo, Math.min(casted, hi));
}

// Python bool(x)：空字串、空陣列、空物件、0、None 為假，其餘為真（NaN 也是真）。
function pyTruthy(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

const INT_STRING = /^\s*([+-]?\d+(?:_\d+)*)\s*$/;
const FLOAT_STRING = /^[+-]?(?:\d+(?:_\d+)*(?:\.(?:\d+(?:_\d+)*)?)?|\.\d+(?:_\d+)*)(?:[eE][+-]?\d+(?:_\d+)*)?$/;

// Python int(x)。回傳 null＝Python 會丟 TypeError/ValueError（呼叫端略過這一筆）；
// int(inf) 在 Python 是 OverflowError，Lambda 會整筆回 400，這裡同樣丟錯。
function pyInt(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") {
    if (Number.isNaN(value)) return null;
    if (!Number.isFinite(value)) throw new SimulationInputError("cannot convert infinity to integer");
    return Math.trunc(value) + 0; // + 0 把 -0 變成 0
  }
  if (typeof value === "string") {
    const m = INT_STRING.exec(value);
    return m ? Number(m[1].replace(/_/g, "")) + 0 : null;
  }
  return null;
}

// Python float(x)。回傳 null＝Python 會丟 TypeError/ValueError。
function pyFloat(value: unknown): number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const s = value.trim();
    if (/^[+-]?(?:inf|infinity)$/i.test(s)) return s.startsWith("-") ? -Infinity : Infinity;
    if (/^[+-]?nan$/i.test(s)) return NaN;
    return FLOAT_STRING.test(s) ? Number(s.replace(/_/g, "")) : null;
  }
  return null;
}

/** 依人生階段建立每年的家庭開支乘數（index 0 = 第 1 年）。階段先依 endYear 穩定排序，與 Python 一致。 */
function buildFamilyMultipliers(rawStages: unknown, years: number): Float64Array {
  const stages: [number, number][] = [];
  if (Array.isArray(rawStages)) {
    for (const stage of rawStages.slice(0, 10)) {
      if (!isPlainObject(stage)) continue;
      const rawEnd = pyInt(getField(stage, "endYear", years));
      if (rawEnd === null) continue;
      const rawSize = pyInt(getField(stage, "familySize", 1));
      if (rawSize === null) continue;
      const endYear = Math.max(1, Math.min(rawEnd, MAX_YEARS));
      const familySize = Math.max(1, Math.min(rawSize, 6));
      stages.push([endYear, FAMILY_MULTIPLIERS[familySize] ?? 1.0]);
    }
  }
  stages.sort((a, b) => a[0] - b[0]);

  const multipliers = new Float64Array(years).fill(1.0);
  let prevEnd = 0;
  for (const [endYear, mult] of stages) {
    const upper = Math.min(endYear, years);
    if (upper > prevEnd) {
      multipliers.fill(mult, prevEnd, upper);
      prevEnd = upper;
    }
  }
  if (stages.length > 0 && prevEnd < years) {
    multipliers.fill(stages[stages.length - 1][1], prevEnd, years); // 最後一個階段延續到模擬結束
  }
  return multipliers;
}

/** 黑天鵝事件：year -> 跌幅（0~1）。超出模擬期的事件直接忽略，不夾到最後一年。 */
function buildCrashMap(data: Payload, years: number): Map<number, number> {
  const rawEvents = getField(data, "blackSwanEvents", []);
  const events: unknown[] = Array.isArray(rawEvents) ? rawEvents.slice(0, 20) : [];

  const legacyYear = getField(data, "blackSwanYear", null);
  if (legacyYear !== null) {
    // 舊版單一事件 payload
    events.push({ year: legacyYear, drop: getField(data, "blackSwanDrop", 30.0) });
  }

  const crashMap = new Map<number, number>();
  for (const event of events) {
    if (!isPlainObject(event)) continue;
    const year = pyInt(getField(event, "year", 0));
    if (year === null) continue;
    const rawDrop = pyFloat(getField(event, "drop", 0.0));
    if (rawDrop === null) continue;
    // Python 的 max(0.0, min(x, 100.0))：NaN 會落到 0，+inf 會落到 100（JS 的 Math.min/max 遇到 NaN 會回 NaN）
    const capped = 100.0 < rawDrop ? 100.0 : rawDrop;
    const drop = (capped > 0.0 ? capped : 0.0) / 100.0;
    if (year >= 1 && year <= years) crashMap.set(year, drop);
  }
  return crashMap;
}

/**
 * 等額本息（名目年利率 / 12，與台灣銀行牌告一致）。annualRate 是小數（0.025），不是百分比。
 * 月利率 0%，或小到年金公式算不出正常結果（低於 MIN_AMORTIZING_MONTHLY_RATE）時只還本金，和 calculator.ts、
 * backend/report/engine.py 同一個規則。
 * 曾經的問題：利率小到 (1+r)^n 在浮點數裡等於 1（例如 1e-14%）時丟錯（比照舊的 Python Lambda 的 ZeroDivisionError），
 * 複利試算卻算得出來（Infinity），三邊不一致；信貸利率的下限改成 0% 以後，手改過的劇本就能帶進這種利率。
 * 舊 Lambda（backend/monte_carlo，網站已不用）照舊會拒絕，scripts/mc_parity.py 不再比對這一項。
 */
function monthlyLoanPayment(principal: number, annualRate: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  const months = years * 12;
  const r = annualRate / 12;
  if (!(r >= MIN_AMORTIZING_MONTHLY_RATE)) return principal / months;
  const factor = (1 + r) ** months;
  return (principal * r * factor) / (factor - 1);
}

/** Python round(x)：四捨五入到整數，剛好 .5 時取偶數（五成雙）。 */
function pyRound(x: number): number {
  let r = Math.round(x);
  if (r - x === 0.5 && r % 2 !== 0) r -= 1;
  return r + 0; // 不輸出 -0
}

/** Python round(x, 2)。只有 x 剛好是 n/8（尾數 .125、.375…）才會是真正的平手，平手取偶數。 */
function pyRound2(x: number): number {
  const eighths = x * 8;
  if (Number.isInteger(eighths) && Math.abs(eighths % 2) === 1) {
    return pyRound(x * 100) / 100;
  }
  return Number(x.toFixed(2));
}

/** np.percentile(..., method="linear") 對已排序陣列取單一百分位，含 NumPy _lerp 的寫法。 */
function npPercentileSorted(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  const virtualIndex = (n - 1) * (q / 100);
  let prev = Math.floor(virtualIndex);
  let next = prev + 1;
  if (virtualIndex >= n - 1) {
    prev = n - 1;
    next = n - 1;
  } else if (virtualIndex < 0) {
    prev = 0;
    next = 0;
  }
  const gamma = virtualIndex - Math.floor(virtualIndex);
  const a = sorted[prev];
  const b = sorted[next];
  const diff = b - a;
  return gamma >= 0.5 ? b - diff * (1 - gamma) : a + diff * gamma;
}

/** np.median：偶數筆取中間兩筆的平均 (a + b) / 2。 */
function npMedianSorted(sorted: Float64Array): number {
  const n = sorted.length;
  const half = n >> 1;
  return n % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

// ---------------------------------------------------------------------------
// 亂數
// ---------------------------------------------------------------------------

export interface Rng {
  /** 32-bit 無號整數 */
  nextU32(): number;
  /** [0, 1) 均勻分配，53-bit 精度（與 NumPy rng.random() 相同解析度） */
  uniform(): number;
  /** 標準常態 N(0, 1) */
  normal(): number;
}

function splitmix32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    t ^= t >>> 15;
    return t >>> 0;
  };
}

function rotl32(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

function entropyWords(count: number): Uint32Array {
  const words = new Uint32Array(count);
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(words);
  } else {
    const sm = splitmix32((Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0);
    for (let i = 0; i < count; i++) words[i] = sm();
  }
  return words;
}

/**
 * xoshiro128**（種子用 SplitMix32 展開）。stream 用來從同一個種子切出互不重疊的亂數流。
 * seed 省略時改用 crypto 亂數，每次結果不同。
 */
export function createRng(seed?: number, stream = 0): Rng {
  let s0: number;
  let s1: number;
  let s2: number;
  let s3: number;
  if (seed === undefined) {
    const w = entropyWords(4);
    s0 = w[0]; s1 = w[1]; s2 = w[2]; s3 = w[3];
  } else {
    const sm = splitmix32(seed);
    for (let i = 0; i < 4 * stream; i++) sm();
    s0 = sm(); s1 = sm(); s2 = sm(); s3 = sm();
  }
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1; // xoshiro 不允許全 0 狀態

  const nextU32 = (): number => {
    const result = Math.imul(rotl32(Math.imul(s1, 5), 7), 9) >>> 0;
    const t = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = rotl32(s3, 11);
    return result;
  };

  const uniform = (): number => ((nextU32() >>> 5) * 67108864 + (nextU32() >>> 6)) / 9007199254740992;

  // Marsaglia 極座標法：每次接受產出兩個樣本；0 < s < 1 保證 Math.log(s) 不會是 -Infinity
  let hasSpare = false;
  let spare = 0;
  const normal = (): number => {
    if (hasSpare) {
      hasSpare = false;
      return spare;
    }
    let u: number;
    let v: number;
    let s: number;
    do {
      u = uniform() * 2 - 1;
      v = uniform() * 2 - 1;
      s = u * u + v * v;
    } while (s === 0 || s >= 1);
    const mul = Math.sqrt((-2 * Math.log(s)) / s);
    spare = v * mul;
    hasSpare = true;
    return u * mul;
  };

  return { nextU32, uniform, normal };
}

function resolveNumSimulations(value: number | undefined): number {
  if (value === undefined) return DEFAULT_NUM_SIMULATIONS;
  if (!Number.isInteger(value) || value < 1 || value > MAX_NUM_SIMULATIONS) {
    throw new RangeError(`numSimulations must be an integer between 1 and ${MAX_NUM_SIMULATIONS}`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// 主程式
// ---------------------------------------------------------------------------

export function runSimulation(data: unknown, options: SimulationOptions = {}): MonteCarloResult {
  if (!isPlainObject(data)) throw new SimulationInputError("body must be a JSON object");
  const n = resolveNumSimulations(options.numSimulations);

  const initialAssets = num(data, "initialAssets", 10_000_000, 0.0, 10_000_000_000);
  const monthlyContribution = num(data, "monthlyContribution", 10_000, 0.0, 10_000_000);
  const monthlyWithdrawal = num(data, "monthlyWithdrawal", 50_000, 0.0, 10_000_000);
  const monthlyInsurance = num(data, "monthlyInsurance", 0.0, 0.0, 1_000_000);
  const years = num(data, "years", 40, 1, MAX_YEARS, true);
  const expectedReturn = num(data, "expectedReturn", 7.0, -50.0, 100.0) / 100.0;
  const volatility = num(data, "volatility", 15.0, 0.0, 100.0) / 100.0;
  const inflationMean = num(data, "inflationMean", 2.0, 0.0, 50.0) / 100.0;
  const salaryGrowthRate = num(data, "salaryGrowthRate", 0.0, 0.0, 20.0) / 100.0;

  const jumpProbability = num(data, "jumpProbability", 0.0, 0.0, 100.0) / 100.0;
  const jumpImpact = num(data, "jumpImpact", 20.0, 0.0, 100.0) / 100.0;
  const isDynamic = pyTruthy(getField(data, "isDynamic", false));
  const dynamicRatio = num(data, "dynamicRatio", 20.0, 0.0, 100.0) / 100.0;

  let leverageAmount = num(data, "leverageAmount", 0.0, 0.0, 10_000_000_000);
  const leverageRate = num(data, "leverageRate", 0.0, 0.0, 100.0) / 100.0;
  const leverageYears = num(data, "leverageYears", 0, 0, MAX_YEARS, true);
  const leverageRecurYears = num(data, "leverageRecurYears", 0, 0, MAX_YEARS, true);
  if (leverageYears === 0) {
    leverageAmount = 0.0; // 沒有還款年限的借款等於白拿本金，視為未啟用
  }

  const familyMultipliers = buildFamilyMultipliers(getField(data, "lifeStages", []), years);
  const crashMap = buildCrashMap(data, years);

  const returnRng = createRng(options.seed, 0);
  const jumpRng = createRng(options.seed, 1);

  // --- 年報酬：對數常態，配對 E[1+r] = 1+μ、Std[r] = σ ---
  let muLog = 0;
  let sigmaLog = 0;
  if (volatility > 0) {
    const sigma2 = Math.log(1 + volatility ** 2 / (1 + expectedReturn) ** 2);
    muLog = Math.log(1 + expectedReturn) - sigma2 / 2;
    sigmaLog = Math.sqrt(sigma2);
  }

  // --- 貸款（所有路徑共用同一條攤還軌跡） ---
  const loanPaymentAmt = monthlyLoanPayment(leverageAmount, leverageRate, leverageYears);
  const loanMonthlyRate = leverageRate / 12;
  let loanBalance = leverageAmount;

  const balance = new Float64Array(n).fill(initialAssets + leverageAmount);
  const everRuined = new Uint8Array(n);
  let prevYearReturns = new Float64Array(n);
  let yearReturns = new Float64Array(n);
  const monthlyGrowth = new Float64Array(n);
  const withdrawal = new Float64Array(n);
  const loanPayments = new Float64Array(12);
  const sorted = new Float64Array(n);

  // 回報淨資產（扣除未償貸款）；非有限值歸 0，對應 np.nan_to_num
  const percentileRow = (year: number): PercentilePoint => {
    for (let s = 0; s < n; s++) {
      const netWorth = balance[s] - loanBalance;
      sorted[s] = Number.isFinite(netWorth) ? netWorth : 0;
    }
    sorted.sort();
    return {
      year,
      p90: pyRound(npPercentileSorted(sorted, 90)),
      p75: pyRound(npPercentileSorted(sorted, 75)),
      p50: pyRound(npPercentileSorted(sorted, 50)),
      p25: pyRound(npPercentileSorted(sorted, 25)),
      p10: pyRound(npPercentileSorted(sorted, 10)),
    };
  };

  const percentilePaths: PercentilePoint[] = [percentileRow(0)];

  for (let y = 1; y <= years; y++) {
    // 當年報酬：對數常態 → 跳躍（乘法）→ 歷史劇本覆寫，順序與 Python 相同
    const crashDrop = crashMap.get(y);
    for (let s = 0; s < n; s++) {
      let r = volatility > 0 ? Math.exp(muLog + sigmaLog * returnRng.normal()) - 1 : expectedReturn;
      if (jumpProbability > 0) {
        const hasJump = jumpRng.uniform() < jumpProbability;
        r = (1 + r) * (1 - (hasJump ? jumpImpact : 0)) - 1;
      }
      if (crashDrop !== undefined) r = -crashDrop;
      yearReturns[s] = r;
      monthlyGrowth[s] = 1 + annualToMonthlyRate(r * 100);
    }

    // 借新還舊：補足本金並重置債務（已破產的路徑也會拿到補款，但破產紀錄不會清掉）
    if (
      leverageRecurYears > 0 &&
      y > 1 &&
      (y - 1) % leverageRecurYears === 0 &&
      leverageAmount > 0 &&
      loanBalance < leverageAmount
    ) {
      const refill = leverageAmount - loanBalance;
      for (let s = 0; s < n; s++) balance[s] = balance[s] + refill;
      loanBalance = leverageAmount;
    }

    const contribution = monthlyContribution * (1 + salaryGrowthRate) ** (y - 1);
    const baseWithdrawal = monthlyWithdrawal * (1 + inflationMean) ** y * familyMultipliers[y - 1];
    if (isDynamic && y > 1) {
      // 動態提領：前一年市場為負，該年生活費縮減
      const reduced = baseWithdrawal * (1 - dynamicRatio);
      for (let s = 0; s < n; s++) withdrawal[s] = prevYearReturns[s] < 0 ? reduced : baseWithdrawal;
    } else {
      withdrawal.fill(baseWithdrawal);
    }

    // 貸款本息與路徑無關，先算好這一年 12 期
    for (let m = 0; m < 12; m++) {
      let loanPayment = 0.0;
      if (loanBalance > 0) {
        const interest = loanBalance * loanMonthlyRate;
        const principal = Math.min(Math.max(0.0, loanPaymentAmt - interest), loanBalance);
        loanPayment = interest + principal;
        loanBalance -= principal;
      }
      loanPayments[m] = loanPayment;
    }

    for (let s = 0; s < n; s++) {
      const growth = monthlyGrowth[s];
      const w = withdrawal[s];
      let b = balance[s];
      for (let m = 0; m < 12; m++) {
        // 加減順序與 Python 相同：balance * (1 + r_m) + contribution - withdrawal - loan_payment - monthly_insurance
        b = b * growth + contribution - w - loanPayments[m] - monthlyInsurance;
        if (b < 0) b = 0; // np.maximum(balance, 0.0)；NaN 會保留，與 NumPy 相同
      }
      balance[s] = b;
      // 投資帳戶一旦歸零就無法再支付支出／貸款 → 視為破產
      if (b <= 0) everRuined[s] = 1;
    }

    percentilePaths.push(percentileRow(y));
    const previous = prevYearReturns;
    prevYearReturns = yearReturns;
    yearReturns = previous;
  }

  // 迴圈結束時 sorted 是最後一年的淨資產
  const medianEndingWealth = pyRound(npMedianSorted(sorted));

  let ruinedCount = 0;
  for (let s = 0; s < n; s++) ruinedCount += everRuined[s];
  const ruinProbability = (ruinedCount / n) * 100.0;
  const successRate = 100.0 - ruinProbability;

  return {
    successRate: pyRound2(successRate),
    ruinProbability: pyRound2(ruinProbability),
    medianEndingWealth,
    percentilePaths,
  };
}

// ---------------------------------------------------------------------------
// Web Worker 訊息格式（lib/montecarlo.worker.ts 只負責轉接）
// ---------------------------------------------------------------------------

export interface MonteCarloRequest {
  id: number;
  payload: unknown;
}

export type MonteCarloResponse =
  | { id: number; ok: true; result: MonteCarloResult }
  | { id: number; ok: false; reason: "input" | "internal" };

export function handleMonteCarloRequest(request: MonteCarloRequest): MonteCarloResponse {
  const id = isPlainObject(request) && typeof request.id === "number" ? request.id : -1;
  if (!isPlainObject(request)) return { id, ok: false, reason: "internal" };
  try {
    return { id, ok: true, result: runSimulation(request.payload) };
  } catch (error) {
    return { id, ok: false, reason: error instanceof SimulationInputError ? "input" : "internal" };
  }
}
