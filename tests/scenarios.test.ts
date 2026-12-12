// lib/scenarios.ts（存在這台裝置瀏覽器裡的劇本）測試。執行：npm test
//
// 曾經出過的問題：getScenarios() 依 localStorage 原始字串快取解析結果，載入劇本時畫面的 state 和快取共用同一批物件，
// 人生事件又是直接改物件本身。結果「載入 A → 改事件金額 → 另存成 B」時，A 也被寫成 B 的金額。
// 修法有兩層：寫入一律重新讀 localStorage（不碰快取）、載入時先複製（快取整份凍結，誰直接改它都會立刻出錯）。
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import type { BasicParams, CustomEvent, MCParams } from "../lib/calculator.ts";
import { calculateFIREAge, calculateProjection } from "../lib/calculator.ts";
import {
  BASIC_FIELD_RANGES,
  DEFAULT_BASIC_PARAMS,
  DEFAULT_HOUSING_PARAMS,
  DEFAULT_MC_PARAMS,
  EVENT_FIELD_RANGES,
  HOUSING_FIELD_RANGES,
  LIFE_STAGE_RANGES,
  MC_FIELD_RANGES,
  clampToRange,
  type FieldRange,
} from "../lib/defaults.ts";
import { MAX_MONEY_INPUT } from "../lib/money.ts";
import {
  canSaveMore,
  cloneScenario,
  deleteScenario,
  getScenarios,
  removeScenario,
  saveScenario,
  subscribeScenarios,
  toLoadedBasicParams,
  toLoadedHousingParams,
  toLoadedLifeStages,
  toLoadedMcParams,
  updateScenario,
} from "../lib/scenarios.ts";

/** 測試用的 localStorage：只存在記憶體裡 */
class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  clear(): void {
    this.data.clear();
  }
}

/** 瀏覽器封鎖網站資料（或空間滿了）時的 localStorage：讀得到，寫入就丟錯 */
class ReadOnlyStorage extends MemoryStorage {
  setItem(): void {
    throw new DOMException("The operation is insecure.", "SecurityError");
  }
}

const storage = new MemoryStorage();
// lib/scenarios.ts 用 typeof window 判斷是不是在瀏覽器裡
Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true, writable: true });
// subscribeScenarios 會掛 storage 事件；node 的 globalThis 有 EventTarget 的方法就沿用，沒有就給空函式
const g = globalThis as unknown as { addEventListener?: unknown; removeEventListener?: unknown };
if (typeof g.addEventListener !== "function") g.addEventListener = () => {};
if (typeof g.removeEventListener !== "function") g.removeEventListener = () => {};

function useStorage(value: MemoryStorage): void {
  Object.defineProperty(globalThis, "localStorage", { value, configurable: true, writable: true });
}

function params(amount: number): BasicParams {
  return {
    currentAssets: 1_000_000,
    monthlyIncome: 60_000,
    monthlyExpense: 30_000,
    monthlyInvestment: 20_000,
    annualReturn: 6,
    investmentYears: 30,
    inflationRate: 2,
    salaryGrowthRate: 2,
    isEventsEnabled: true,
    customEvents: [{ year: 5, name: "買車", amount, type: "one-time", duration: 1, isInsurable: false }],
  };
}

function storedAmount(name: string): number | undefined {
  const raw = storage.getItem("lifescope_scenarios");
  const list = raw ? (JSON.parse(raw) as { name: string; params: BasicParams }[]) : [];
  return list.find((s) => s.name === name)?.params.customEvents?.[0]?.amount;
}

describe("saved scenarios (lib/scenarios.ts)", () => {
  beforeEach(() => {
    useStorage(storage);
    storage.clear();
  });

  test("load A, edit a life event, save as B: A keeps its own numbers", () => {
    assert.ok(saveScenario({ name: "A", params: params(-800_000) }).ok);

    // 畫面用 useSyncExternalStore 拿到的清單（凍結的），再照 page.tsx 的 handleLoad 載入 A
    const [savedA] = getScenarios();
    const state: BasicParams = toLoadedBasicParams(savedA.params);

    // 就算哪裡又直接改了 state 裡的事件物件，也只改到複製出來的那份
    state.customEvents![0].amount = -1_500_000;
    assert.ok(saveScenario({ name: "B", params: state }).ok);

    assert.equal(storedAmount("A"), -800_000);
    assert.equal(storedAmount("B"), -1_500_000);
    assert.equal(getScenarios().find((s) => s.name === "A")?.params.customEvents?.[0]?.amount, -800_000);
  });

  test("the cached list is frozen, so editing it in place fails loudly instead of corrupting saves", () => {
    saveScenario({ name: "A", params: params(-800_000) });
    const [savedA] = getScenarios();
    assert.ok(Object.isFrozen(getScenarios()));
    assert.throws(() => {
      savedA.params.customEvents![0].amount = -1_500_000;
    }, TypeError);
    assert.throws(() => {
      getScenarios().push(savedA);
    }, TypeError);
    assert.equal(storedAmount("A"), -800_000);
  });

  test("the same storage contents give the same array (useSyncExternalStore needs a stable snapshot)", () => {
    saveScenario({ name: "A", params: params(-800_000) });
    assert.equal(getScenarios(), getScenarios());
    saveScenario({ name: "B", params: params(-100_000) });
    assert.equal(getScenarios().length, 2);
  });

  test("a loaded copy can be edited freely and does not change the list on screen", () => {
    saveScenario({ name: "A", params: params(-800_000) });
    const copy = cloneScenario(getScenarios()[0]);
    assert.ok(!Object.isFrozen(copy.params.customEvents));
    copy.params.customEvents![0].amount = 1;
    assert.equal(getScenarios()[0].params.customEvents?.[0]?.amount, -800_000);
  });

  test("delete and update write fresh data, keep the other scenarios intact, and the limit is 3", () => {
    const a = saveScenario({ name: "A", params: params(-800_000) });
    const b = saveScenario({ name: "B", params: params(-200_000) });
    assert.ok(a.ok && b.ok);
    saveScenario({ name: "C", params: params(-300_000) });
    assert.equal(canSaveMore(), false);
    assert.deepEqual(saveScenario({ name: "D", params: params(-400_000) }), { ok: false, reason: "limit" });

    assert.ok(updateScenario(b.scenario.id, { name: "B2" }));
    assert.ok(deleteScenario(a.scenario.id));
    assert.equal(deleteScenario("missing"), false);

    assert.deepEqual(getScenarios().map((s) => s.name), ["B2", "C"]);
    assert.equal(storedAmount("B2"), -200_000);
    assert.equal(storedAmount("C"), -300_000);
    assert.equal(canSaveMore(), true);
  });

  test("broken or wrongly shaped storage is ignored instead of crashing the page", () => {
    storage.setItem("lifescope_scenarios", "{not json");
    assert.deepEqual(getScenarios(), []);
    storage.setItem("lifescope_scenarios", JSON.stringify([{ id: "x", name: "壞的" }, { id: "y", name: "空的", params: {} }]));
    // 外形對的留在清單上（使用者還能刪掉它）；params 是空的也一樣，載入時由 toLoadedBasicParams 補齊（見下一組測試）
    const list = getScenarios();
    assert.deepEqual(list.map((s) => s.name), ["空的"]);
    const loaded = toLoadedBasicParams(list[0].params);
    // 沒存的年調薪是 0（存檔當時的意思），其他用畫面預設值
    assert.deepEqual(loaded, { ...DEFAULT_BASIC_PARAMS, salaryGrowthRate: 0, customEvents: [] });
  });

  // 曾經的問題：刪除成功時畫面什麼都不說，「最多只能存 3 組」的紅框留著，和「已存 2/3 組」同時出現。
  // 頁面要知道刪掉的是哪一組，才能換成「已刪除「A」」（page.tsx 的 handleDelete，tests/readability.test.ts 檢查有接上）。
  test("removeScenario says which scenario was deleted, or why it was not", () => {
    const a = saveScenario({ name: "A", params: params(-800_000) });
    saveScenario({ name: "B", params: params(-200_000) });
    saveScenario({ name: "C", params: params(-300_000) });
    assert.ok(a.ok);
    assert.deepEqual(saveScenario({ name: "D", params: params(-400_000) }), { ok: false, reason: "limit" });

    assert.deepEqual(removeScenario(a.scenario.id), { ok: true, name: "A" });
    assert.deepEqual(getScenarios().map((s) => s.name), ["B", "C"]);
    assert.equal(canSaveMore(), true, "刪掉一組之後就能再存");
    assert.deepEqual(removeScenario(a.scenario.id), { ok: false, reason: "missing" }, "已經不在的劇本（例如別的分頁刪掉了）");

    const blocked = new ReadOnlyStorage();
    blocked.getItem = (key) => storage.getItem(key);
    useStorage(blocked);
    try {
      const b = getScenarios().find((s) => s.name === "B");
      assert.ok(b);
      assert.deepEqual(removeScenario(b.id), { ok: false, reason: "storage" });
    } finally {
      useStorage(storage);
    }
    assert.deepEqual(getScenarios().map((s) => s.name), ["B", "C"]);
  });

  // 曾經的問題：寫入失敗時 setItem 的錯誤從點擊事件丟出去，React 不顯示任何東西，使用者按「存檔」像是沒反應。
  test("when the browser refuses to store data, save/update/delete report failure instead of throwing", () => {
    const first = saveScenario({ name: "A", params: params(-800_000) });
    assert.ok(first.ok);
    const before = storage.getItem("lifescope_scenarios");

    const blocked = new ReadOnlyStorage();
    blocked.getItem = (key) => storage.getItem(key); // 讀得到原本的劇本，寫不進去
    useStorage(blocked);
    let notified = 0;
    const unsubscribe = subscribeScenarios(() => {
      notified += 1;
    });
    try {
      assert.deepEqual(saveScenario({ name: "B", params: params(-100_000) }), { ok: false, reason: "storage" });
      assert.equal(updateScenario(first.scenario.id, { name: "A2" }), null);
      assert.equal(deleteScenario(first.scenario.id), false);
      assert.equal(notified, 0, "寫入失敗時不該通知畫面重新讀取");
    } finally {
      unsubscribe();
      useStorage(storage);
    }
    assert.equal(storage.getItem("lifescope_scenarios"), before, "原本的存檔不能被改到");
    assert.deepEqual(getScenarios().map((s) => s.name), ["A"]);
  });
});

// 曾經的問題：載入時只補 4 個欄位的預設值，其他欄位原樣展開。2026-04-21 以前存的劇本沒有 salaryGrowthRate，
// 「年調薪幅度」輸入框拿到 undefined，formatNumber 呼叫 undefined.toFixed，在「複利試算」按「載入」整頁崩潰。
describe("loading a saved scenario (toLoaded*)", () => {
  /** 所有欄位都要是和預設值同一種值；數字一定是有限數 */
  function assertComplete(loaded: Record<string, unknown>, defaults: Record<string, unknown>) {
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = loaded[key];
      if (typeof fallback === "number") assert.ok(Number.isFinite(value), `${key} 應該是有限數，實際是 ${String(value)}`);
      else if (Array.isArray(fallback)) assert.ok(Array.isArray(value), `${key} 應該是陣列`);
      else assert.equal(typeof value, typeof fallback, key);
    }
  }

  test("empty params get every field from the defaults, except a missing raise, which was 0 when saved", () => {
    const loaded = toLoadedBasicParams({});
    assertComplete(loaded as unknown as Record<string, unknown>, DEFAULT_BASIC_PARAMS as unknown as Record<string, unknown>);
    assert.equal(loaded.salaryGrowthRate, 0);
    assert.deepEqual(toLoadedBasicParams(undefined), toLoadedBasicParams({}));
    assert.deepEqual(toLoadedBasicParams([1, 2]), toLoadedBasicParams({}));
  });

  test("a scenario saved in April 2026 (7 fields, no salaryGrowthRate) keeps its numbers and fills the rest", () => {
    // cb63c1a（2026-04-11）時劇本的 params 只有這 7 個欄位；9c82a19（2026-04-21）才加上 salaryGrowthRate
    const april = {
      currentAssets: 800_000,
      monthlyIncome: 60_000,
      monthlyExpense: 32_000,
      monthlyInvestment: 18_000,
      annualReturn: 6.5,
      investmentYears: 25,
      inflationRate: 1.5,
    };
    const loaded = toLoadedBasicParams(april);
    assertComplete(loaded as unknown as Record<string, unknown>, DEFAULT_BASIC_PARAMS as unknown as Record<string, unknown>);
    // 年調薪：存檔當時沒有這個設定，是用「不調薪」算的（不是畫面預設的 3%）
    assert.deepEqual({ ...loaded }, { ...DEFAULT_BASIC_PARAMS, ...april, salaryGrowthRate: 0, customEvents: [] });
  });

  // 曾經的問題：缺 salaryGrowthRate 的舊劇本被補成畫面預設的 3%，載入後期末資產多約 30%、財務自由早 3 年，畫面上沒有任何提示。
  // 載入只能讓輸入框不再崩潰，不能改掉試算的數字：每個時期的劇本，載入後算出來要和存檔當時（直接拿存檔交給引擎）一模一樣。
  test("old scenarios from every period give exactly the numbers they gave when saved", () => {
    const april = {
      currentAssets: 500_000,
      monthlyIncome: 50_000,
      monthlyExpense: 30_000,
      monthlyInvestment: 15_000,
      annualReturn: 7,
      investmentYears: 30,
      inflationRate: 2,
    };
    const shapes: Record<string, Record<string, unknown>> = {
      // 2026-04-11～04-20：7 個欄位
      april,
      // 2026-04-25（fc8f6e9）：加上借款，還沒有續借頻率
      leverage: { ...april, salaryGrowthRate: 2, leverageAmount: 1_000_000, leverageRate: 2.5, leverageYears: 7 },
      // 2026-04-30（2c90ae8）：有人生事件、還沒有「開啟人生事件」開關。當時的引擎一律把事件算進去
      // （05-01 加上開關後，引擎才把「沒有開關」當成關閉），所以存檔當時的數字要用 isEventsEnabled: true 算，見下面 engineWhenSaved
      eventsNoSwitch: { ...april, salaryGrowthRate: 1, customEvents: [{ year: 5, name: "買車", amount: -800_000 }] },
      // 2026-05-01（91175c9）～06-07：有開關，還沒有摩擦成本、保險、理專
      eventsSwitch: {
        ...april,
        salaryGrowthRate: 1,
        leverageAmount: 0,
        leverageRate: 2.5,
        leverageYears: 7,
        leverageRecurYears: 0,
        isEventsEnabled: true,
        customEvents: [{ year: 5, name: "買車", amount: -800_000, type: "one-time", duration: 1 }],
      },
    };
    // 存檔當時的引擎怎麼算：2c90ae8 的 calculateProjection 沒有開關，事件一律計入
    const engineWhenSaved: Record<string, Partial<BasicParams>> = { eventsNoSwitch: { isEventsEnabled: true } };
    for (const [name, saved] of Object.entries(shapes)) {
      const whenSaved = calculateProjection({ ...(saved as unknown as BasicParams), ...engineWhenSaved[name] });
      const loaded = calculateProjection(toLoadedBasicParams(saved));
      assert.deepEqual(loaded, whenSaved, name);
    }
  });

  // 曾經的問題：2026-04-30 存的劇本有事件、沒有開關，載入後事件被關掉，期末資產多了約 434 萬（第 5 年買車 80 萬那筆沒扣）。
  test("a scenario saved with events but before the events switch existed loads with events on", () => {
    const saved = { investmentYears: 30, customEvents: [{ year: 5, name: "買車", amount: -800_000 }] };
    assert.equal(toLoadedBasicParams(saved).isEventsEnabled, true);
    // 有存開關的劇本照存的值，關掉的就是關掉
    assert.equal(toLoadedBasicParams({ ...saved, isEventsEnabled: false }).isEventsEnabled, false);
    // 沒有開關、也沒有（有效的）事件：維持預設的關閉
    assert.equal(toLoadedBasicParams({ investmentYears: 30 }).isEventsEnabled, false);
    assert.equal(toLoadedBasicParams({ customEvents: [] }).isEventsEnabled, false);
    assert.equal(toLoadedBasicParams({ customEvents: [{ name: "沒有年份", amount: -1 }] }).isEventsEnabled, false);
  });

  test("a raise that was saved but is broken (null from a saved NaN) uses the screen default", () => {
    assert.equal(toLoadedBasicParams({ salaryGrowthRate: null }).salaryGrowthRate, DEFAULT_BASIC_PARAMS.salaryGrowthRate);
    assert.equal(toLoadedBasicParams({ salaryGrowthRate: "2" }).salaryGrowthRate, DEFAULT_BASIC_PARAMS.salaryGrowthRate);
    assert.equal(toLoadedBasicParams({ salaryGrowthRate: 1.5 }).salaryGrowthRate, 1.5);
  });

  // 曾經的問題：金額上限只夾住輸入框，載入劇本沒有夾；上限加上以前存的劇本（或手改過的 localStorage）
  // 可以帶進 1.5e308，滑桿放大後的上限 Math.ceil(v × 1.5) 變成 Infinity。
  test("money loaded from a scenario is capped like the input boxes", () => {
    const basic = toLoadedBasicParams({
      currentAssets: 1.5e308,
      monthlyIncome: -2e15,
      monthlyExpense: 3e16,
      monthlyInvestment: 15_000,
      leverageAmount: 1e300,
      insurancePremium: 9e15,
      customEvents: [
        { year: 3, name: "x", amount: -1e20 },
        { year: 4, name: "y", amount: 1e18 },
        { year: 5, name: "z", amount: -800_000 },
      ],
    });
    assert.equal(basic.currentAssets, MAX_MONEY_INPUT);
    assert.equal(basic.monthlyIncome, -MAX_MONEY_INPUT);
    assert.equal(basic.monthlyExpense, MAX_MONEY_INPUT);
    assert.equal(basic.monthlyInvestment, 15_000, "上限以內的金額不變");
    assert.equal(basic.leverageAmount, MAX_MONEY_INPUT);
    assert.equal(basic.insurancePremium, MAX_MONEY_INPUT);
    assert.deepEqual(basic.customEvents?.map((e) => e.amount), [-MAX_MONEY_INPUT, MAX_MONEY_INPUT, -800_000]);
    assert.ok(Number.isFinite(Math.ceil(basic.currentAssets * 1.5)), "滑桿放大後的上限不會變成 Infinity");

    const housing = toLoadedHousingParams({ initialCapital: 1e308, housePrice: 2e15, monthlyRent: -1e16, loanYears: 30 });
    assert.equal(housing.initialCapital, MAX_MONEY_INPUT);
    assert.equal(housing.housePrice, MAX_MONEY_INPUT);
    assert.equal(housing.monthlyRent, -MAX_MONEY_INPUT);
    assert.equal(housing.loanYears, 30);
  });

  // 曾經的問題：載入時只夾金額，百分比與年數原樣放進畫面。投資報酬率 1e9%、比較年數 1e9 讓統計卡露出科學記號、分頁卡死。
  // 範圍和輸入框同一份（lib/defaults.ts），載入後的值一定是輸入框打得出來的值。
  test("percentages and years loaded from a scenario are clamped to the same ranges as the input boxes", () => {
    const basic = toLoadedBasicParams({
      annualReturn: 1e6,
      investmentYears: 1e6,
      inflationRate: -3,
      salaryGrowthRate: 99,
      leverageRate: 1e9,
      leverageYears: 0,
      leverageRecurYears: 1e9,
      frictionRate: 1e9,
    });
    assert.equal(basic.annualReturn, BASIC_FIELD_RANGES.annualReturn.max);
    assert.equal(basic.investmentYears, BASIC_FIELD_RANGES.investmentYears.max);
    assert.equal(basic.inflationRate, BASIC_FIELD_RANGES.inflationRate.min);
    assert.equal(basic.salaryGrowthRate, BASIC_FIELD_RANGES.salaryGrowthRate.max);
    assert.equal(basic.leverageRate, BASIC_FIELD_RANGES.leverageRate.max);
    assert.equal(basic.leverageYears, BASIC_FIELD_RANGES.leverageYears.min);
    assert.equal(basic.leverageRecurYears, BASIC_FIELD_RANGES.leverageRecurYears.max);
    assert.equal(basic.frictionRate, BASIC_FIELD_RANGES.frictionRate.max);

    const housing = toLoadedHousingParams({ yearsToCompare: 1e9, investReturn: 1e9, downPaymentPercent: 500, loanYears: 1, graceYears: 99, houseAppreciationRate: -50 });
    assert.equal(housing.yearsToCompare, HOUSING_FIELD_RANGES.yearsToCompare.max);
    assert.equal(housing.investReturn, HOUSING_FIELD_RANGES.investReturn.max);
    assert.equal(housing.downPaymentPercent, 100);
    assert.equal(housing.loanYears, HOUSING_FIELD_RANGES.loanYears.min);
    assert.equal(housing.graceYears, HOUSING_FIELD_RANGES.graceYears.max);
    assert.equal(housing.houseAppreciationRate, HOUSING_FIELD_RANGES.houseAppreciationRate.min);

    const mc = toLoadedMcParams(
      { ...DEFAULT_MC_PARAMS, blackSwanYear: 5 },
      { volatility: 1e9, blackSwanYear: 1e9, blackSwanDrop: 250, jumpProbability: 0, jumpImpact: 1e9, dynamicRatio: -5 },
    );
    assert.equal(mc.volatility, MC_FIELD_RANGES.volatility.max);
    assert.equal(mc.blackSwanYear, MC_FIELD_RANGES.blackSwanYear.max);
    assert.equal(mc.blackSwanDrop, 100);
    assert.equal(mc.jumpProbability, MC_FIELD_RANGES.jumpProbability.min);
    assert.equal(mc.jumpImpact, 100);
    assert.equal(mc.dynamicRatio, MC_FIELD_RANGES.dynamicRatio.min);
  });

  test("values inside the ranges load unchanged, and every default is inside its range", () => {
    const inRange = { annualReturn: 6.5, investmentYears: 25, inflationRate: 1.5, salaryGrowthRate: 0, leverageRate: 3.2, frictionRate: 0.5 };
    const basic = toLoadedBasicParams(inRange);
    for (const [key, value] of Object.entries(inRange)) assert.equal(basic[key as keyof BasicParams], value, key);
    const housing = toLoadedHousingParams({ yearsToCompare: 35, investReturn: 6, houseAppreciationRate: -2, graceYears: 2.5 });
    assert.deepEqual(
      [housing.yearsToCompare, housing.investReturn, housing.houseAppreciationRate, housing.graceYears],
      [35, 6, -2, 2.5],
      "寬限期的小數由畫面說明（HousingTab 的 graceNote），載入時不改",
    );
    const inside = (value: unknown, range: FieldRange) => typeof value === "number" && value >= range.min && value <= range.max;
    for (const [key, range] of Object.entries(BASIC_FIELD_RANGES)) {
      assert.ok(inside(DEFAULT_BASIC_PARAMS[key as keyof BasicParams], range), `DEFAULT_BASIC_PARAMS.${key}`);
    }
    for (const [key, range] of Object.entries(HOUSING_FIELD_RANGES)) {
      assert.ok(inside(DEFAULT_HOUSING_PARAMS[key as keyof typeof DEFAULT_HOUSING_PARAMS], range), `DEFAULT_HOUSING_PARAMS.${key}`);
    }
    for (const [key, range] of Object.entries(MC_FIELD_RANGES)) assert.ok(inside(DEFAULT_MC_PARAMS[key as keyof MCParams], range), `MC ${key}`);
    for (const range of [...Object.values(BASIC_FIELD_RANGES), ...Object.values(HOUSING_FIELD_RANGES), ...Object.values(MC_FIELD_RANGES)]) {
      assert.ok(Object.isFrozen(range), "範圍表不能被改");
    }
  });

  // 每一個不是金額、也不是開關的數字欄位都要有範圍；少了一個，那個欄位載入時就不會被夾住
  test("every number field that is not money has a range", () => {
    const money = new Set(["currentAssets", "monthlyIncome", "monthlyExpense", "monthlyInvestment", "leverageAmount", "insurancePremium", "initialCapital", "housePrice", "monthlyRent"]);
    const numberFields = (params: object) =>
      Object.entries(params)
        .filter(([key, value]) => typeof value === "number" && !money.has(key))
        .map(([key]) => key)
        .sort();
    assert.deepEqual(numberFields(DEFAULT_BASIC_PARAMS), Object.keys(BASIC_FIELD_RANGES).sort());
    assert.deepEqual(numberFields(DEFAULT_HOUSING_PARAMS), Object.keys(HOUSING_FIELD_RANGES).sort());
    assert.deepEqual(numberFields(DEFAULT_MC_PARAMS), Object.keys(MC_FIELD_RANGES).sort());
  });

  test("clampToRange: NaN falls back, infinities go to the ends", () => {
    const r = { min: 1, max: 10 };
    assert.equal(clampToRange(Number.NaN, r), 1);
    assert.equal(clampToRange(Number.NaN, r, 5), 5);
    assert.equal(clampToRange(Number.POSITIVE_INFINITY, r), 10, "輸入框打 1e400 是 Infinity，夾到上限");
    assert.equal(clampToRange(Number.NEGATIVE_INFINITY, r), 1);
    assert.equal(clampToRange(4.5, r), 4.5);
  });

  // 曾經的問題：事件的年份與持續年數載入時只檢查是不是數字。第 0 年的事件試算不會計入，表格與提示框卻寫「現在（第 0 年）買車：合計 0 元」；
  // 持續 50 年的收入中斷，輸入框顯示超過上限 10 的數字；年份 1e9 也原樣放進輸入框。
  test("life event years and durations are whole numbers inside the input ranges", () => {
    const loaded = toLoadedBasicParams({
      customEvents: [
        { year: 0, name: "第 0 年", amount: -1 },
        { year: 1e9, name: "很遠", amount: -1, type: "interruption", duration: 3 },
        { year: 3, name: "很久", amount: -1, type: "interruption", duration: 50 },
        { year: 2.4, name: "小數", amount: -1 },
        { year: 5, name: "持續小數", amount: -1, type: "interruption", duration: 2.5 },
      ],
    }).customEvents!;
    for (const e of loaded) {
      assert.ok(Number.isInteger(e.year) && e.year >= EVENT_FIELD_RANGES.year.min && e.year <= EVENT_FIELD_RANGES.year.max, `${e.name} 年份 ${e.year}`);
      assert.ok(Number.isInteger(e.duration) && e.duration! >= 1 && e.duration! <= EVENT_FIELD_RANGES.duration.max, `${e.name} 持續 ${e.duration}`);
    }
    // 很遠（第 1e9 年、持續 3 年）：整段往前移到第 50 年，長度照舊是 3 年（曾經被寫成 [50, 10]：把超過 50 的年數灌進持續年數）
    assert.deepEqual(loaded.map((e) => [e.year, e.duration]), [[1, 1], [50, 3], [3, 10], [3, 1], [5, 3]]);
  });

  // 曾經的問題：持續年數用「結束年減掉被夾過的開始年」。第 55 年、持續 2 年變成第 50 年、持續 7 年，
  // 提早退休的 100 年試算多扣 5 年，「持續幾年」的輸入框也顯示 7。單次事件的持續年數也被灌大。
  test("an event after year 50 moves to year 50 without getting longer", () => {
    const loaded = toLoadedBasicParams({
      customEvents: [
        { year: 55, name: "中斷", amount: -1, type: "interruption", duration: 2 },
        { year: 55, name: "單次", amount: -1, type: "one-time", duration: 1 },
        { year: 50.5, name: "小數", amount: -1, type: "interruption", duration: 2 },
        { year: 60, name: "很久", amount: -1, type: "interruption", duration: 20 },
      ],
    }).customEvents!;
    assert.deepEqual(loaded.map((e) => [e.year, e.duration]), [[50, 2], [50, 1], [50, 2], [50, 10]]);
  });

  // 輸入框打得出來的事件（第 1～50 年、持續 1～10 年）載入後要一模一樣，包括延伸到第 50 年以後的收入中斷
  // （第 48 年、持續 5 年：計畫最多 50 年，但提早退休的 100 年試算會算到第 51、52 年）
  test("every event the input boxes can produce loads unchanged", () => {
    const events: CustomEvent[] = [];
    for (let year = EVENT_FIELD_RANGES.year.min; year <= EVENT_FIELD_RANGES.year.max; year++) {
      events.push({ year, name: `單次 ${year}`, amount: -1, type: "one-time", duration: 1, isInsurable: false });
      for (let duration = EVENT_FIELD_RANGES.duration.min; duration <= EVENT_FIELD_RANGES.duration.max; duration++) {
        events.push({ year, name: `中斷 ${year}-${duration}`, amount: -1, type: "interruption", duration, isInsurable: true });
      }
    }
    assert.deepEqual(toLoadedBasicParams({ customEvents: events }).customEvents, events);
  });

  // 曾經的問題：整段在第 1 年以前就結束的收入中斷（引擎從來沒算到），被夾成第 1 年、持續 1 年，載入後憑空多扣一年
  test("an interruption that ended before year 1 is dropped instead of coming back at year 1", () => {
    const expired = [
      { year: -5, name: "很早", amount: -300_000, type: "interruption", duration: 3 },
      { year: 0, name: "第 0 年一年", amount: -300_000, type: "interruption", duration: 1 },
      { year: -0.5, name: "小數", amount: -300_000, type: "interruption", duration: 1.2 },
    ];
    const kept = { year: 0, name: "跨到第 1 年", amount: -300_000, type: "interruption", duration: 1.5 };
    const loaded = toLoadedBasicParams({ customEvents: [...expired, kept] }).customEvents!;
    assert.deepEqual(loaded.map((e) => [e.name, e.year, e.duration]), [["跨到第 1 年", 1, 1]]);
  });

  // 換成整數時照引擎的規則（isEventActiveInYear：收入中斷算 [年份, 年份 + 持續) 之間的每一個整數年），這些存檔算出來和以前一樣
  test("whole-number years keep the years the engine used to count for these saved events", () => {
    const base = { ...DEFAULT_BASIC_PARAMS, investmentYears: 30, isEventsEnabled: true, customEvents: [] as CustomEvent[] };
    const shapes: CustomEvent[][] = [
      [{ year: 5, name: "整數", amount: -800_000, type: "interruption", duration: 3 }],
      [{ year: 2.4, name: "小數開始", amount: -300_000, type: "interruption", duration: 3 }],
      [{ year: 2.4, name: "小數開始、小數持續", amount: -300_000, type: "interruption", duration: 2.4 }],
      [{ year: 5, name: "持續小數", amount: -300_000, type: "interruption", duration: 2.5 }],
      [{ year: -2, name: "第 1 年以前開始", amount: -300_000, type: "interruption", duration: 5 }],
      [{ year: 0, name: "第 0 年開始", amount: -300_000, type: "interruption", duration: 3 }],
      [{ year: 7, name: "單次", amount: -800_000, type: "one-time", duration: 1 }],
      [{ year: -5, name: "第 1 年以前就結束", amount: -300_000, type: "interruption", duration: 3 }],
      [{ year: 0, name: "只有第 0 年", amount: -300_000, type: "interruption", duration: 1 }],
      [{ year: 28, name: "延伸到計畫以後", amount: -300_000, type: "interruption", duration: 5 }],
    ];
    for (const events of shapes) {
      const saved = { ...base, customEvents: events };
      const whenSaved = calculateProjection(saved);
      const loaded = calculateProjection(toLoadedBasicParams(saved));
      assert.deepEqual(loaded, whenSaved, events[0].name);
      // 提早退休的試算跑 100 年，第 30 年以後的事件也會用到
      assert.equal(calculateFIREAge(toLoadedBasicParams(saved)), calculateFIREAge(saved), `${events[0].name}（提早退休）`);
    }
  });

  test("life stage end years are clamped to 1–50 like the input box", () => {
    const loaded = toLoadedLifeStages([
      { endYear: 0, familySize: 1 },
      { endYear: 30, familySize: 3 },
      { endYear: 1e9, familySize: 2 },
    ]);
    assert.deepEqual(loaded?.map((s) => s.endYear), [LIFE_STAGE_RANGES.endYear.min, 30, LIFE_STAGE_RANGES.endYear.max]);
  });

  // 曾經的問題（夾範圍時帶進來的）：引擎把借款年限 0 當成沒有借款；年限的範圍是 1～40，夾範圍把 0 變成 1，
  // 「借 100 萬、年限 0」（等於沒借）的劇本載入後變成一筆 1 年期的借款，頁面也依金額打開槓桿開關。
  test("a loan with a term of 0 years (no loan, as the engine sees it) stays no loan", () => {
    const saved = { ...DEFAULT_BASIC_PARAMS, customEvents: [], leverageAmount: 1_000_000, leverageRate: 3, leverageYears: 0 };
    const loaded = toLoadedBasicParams(saved);
    assert.equal(loaded.leverageAmount, 0, "頁面依金額決定要不要打開槓桿開關");
    assert.equal(loaded.leverageYears, BASIC_FIELD_RANGES.leverageYears.min);
    assert.deepEqual(calculateProjection(loaded), calculateProjection(saved), "算出來和存檔當時一樣（沒有借款）");
    // 有年限的借款不受影響
    assert.equal(toLoadedBasicParams({ ...saved, leverageYears: 7 }).leverageAmount, 1_000_000);
  });

  // 曾經的問題：信貸利率的範圍是 1～16%（滑桿從 fc8f6e9 起最小值就是 1，沒有理由），夾範圍把 0% 變成 1%。
  // 三個試算引擎都把 0% 當成零利率借款（只還本金），所以 0% 的劇本載入後每月還款、期末資產都變了。
  test("a 0% loan stays 0%, and loads with the same numbers as when it was saved", () => {
    const saved = { ...DEFAULT_BASIC_PARAMS, customEvents: [], leverageAmount: 1_000_000, leverageRate: 0, leverageYears: 7 };
    const loaded = toLoadedBasicParams(saved);
    assert.equal(loaded.leverageRate, 0);
    assert.equal(loaded.leverageAmount, 1_000_000);
    assert.deepEqual(calculateProjection(loaded), calculateProjection(saved));
    assert.equal(BASIC_FIELD_RANGES.leverageRate.min, 0, "輸入框也打得出 0%");
    // 負的利率沒有意義，照樣夾到 0
    assert.equal(toLoadedBasicParams({ ...saved, leverageRate: -2 }).leverageRate, 0);
  });

  test("null (a saved NaN), strings and other wrong types fall back to the default", () => {
    const loaded = toLoadedBasicParams({
      annualReturn: null,
      inflationRate: "2",
      salaryGrowthRate: Number.POSITIVE_INFINITY,
      monthlyExpense: 45_000,
      isBankerEnabled: "yes",
      isEventsEnabled: true,
      unknownField: 1,
    });
    assert.equal(loaded.annualReturn, DEFAULT_BASIC_PARAMS.annualReturn);
    assert.equal(loaded.inflationRate, DEFAULT_BASIC_PARAMS.inflationRate);
    assert.equal(loaded.salaryGrowthRate, DEFAULT_BASIC_PARAMS.salaryGrowthRate);
    assert.equal(loaded.monthlyExpense, 45_000);
    assert.equal(loaded.isBankerEnabled, false);
    assert.equal(loaded.isEventsEnabled, true);
    assert.ok(!("unknownField" in loaded));
  });

  test("life events: broken ones are dropped, missing details are filled, the rest are fresh copies", () => {
    const saved = deepFrozen({
      customEvents: [
        { year: 5, name: "買車", amount: -800_000, type: "one-time", duration: 1, isInsurable: false },
        { year: 8, amount: -600_000, type: "interruption" }, // 沒有名稱、年數、保險
        { year: "3", name: "壞的", amount: 1 },
        { name: "沒有年份", amount: -1 },
        { year: 2, name: "沒有金額" },
        null,
        "x",
      ],
    });
    const loaded = toLoadedBasicParams(saved);
    assert.deepEqual(loaded.customEvents, [
      { year: 5, name: "買車", amount: -800_000, type: "one-time", duration: 1, isInsurable: false },
      { year: 8, name: "", amount: -600_000, type: "interruption", duration: 1, isInsurable: false },
    ]);
    // 存檔清單是凍結的；載入的事件是新物件，畫面可以改
    loaded.customEvents![0].amount = 1;
    assert.equal((saved.customEvents[0] as { amount: number }).amount, -800_000);
    assert.deepEqual(toLoadedBasicParams({ customEvents: { 0: {} } }).customEvents, []);
  });

  test("housing: an old scenario without graceYears and null values use the housing defaults", () => {
    const old = { ...DEFAULT_HOUSING_PARAMS, housePrice: 12_000_000 } as Record<string, unknown>;
    delete old.graceYears;
    const loaded = toLoadedHousingParams(old);
    assert.equal(loaded.graceYears, 0);
    assert.equal(loaded.housePrice, 12_000_000);
    assert.equal(toLoadedHousingParams({ loanYears: null }).loanYears, DEFAULT_HOUSING_PARAMS.loanYears);
    assertComplete(toLoadedHousingParams({}) as unknown as Record<string, unknown>, DEFAULT_HOUSING_PARAMS as unknown as Record<string, unknown>);
  });

  test("Monte Carlo settings start from the current screen and keep the old rules", () => {
    const current: MCParams = {
      phase: "decumulation",
      volatility: 15,
      isScenarioEnabled: true,
      scenarioId: "custom",
      blackSwanYear: 5,
      blackSwanDrop: 30,
      isJumpEnabled: true,
      jumpProbability: 5,
      jumpImpact: 20,
      isDynamic: false,
      dynamicRatio: 20,
    };
    const loaded = toLoadedMcParams(current, { volatility: null, phase: "sideways", blackSwanYear: 0, jumpImpact: 35, scenarioId: "dotcom_2008" });
    assert.equal(loaded.volatility, 15, "null 不能蓋掉目前的值");
    assert.equal(loaded.phase, "decumulation", "看不懂的階段維持目前的值");
    assert.equal(loaded.blackSwanYear, 1, "舊劇本可能存了 0，滑桿最小是 1");
    assert.equal(loaded.jumpImpact, 35);
    assert.equal(loaded.scenarioId, "dotcom_2008");
    assert.equal(loaded.isJumpEnabled, false, "沒存「開啟」就當成關閉（和以前一樣）");
    assert.equal(loaded.isScenarioEnabled, false);
    assert.equal(toLoadedMcParams(current, { phase: "accumulation", isJumpEnabled: true }).phase, "accumulation");
    assert.equal(toLoadedMcParams(current, { isJumpEnabled: true }).isJumpEnabled, true);
  });

  test("life stages are used only when all three are valid", () => {
    const good = deepFrozen([
      { endYear: 10, familySize: 1 },
      { endYear: 30, familySize: 3 },
      { endYear: 50, familySize: 2 },
    ]);
    const loaded = toLoadedLifeStages(good);
    assert.deepEqual(loaded, good);
    assert.notEqual(loaded?.[0], good[0], "要是新物件");
    assert.equal(toLoadedLifeStages([good[0], good[1]]), null);
    assert.equal(toLoadedLifeStages([good[0], null, good[2]]), null);
    assert.equal(toLoadedLifeStages([good[0], { endYear: 30, familySize: 7 }, good[2]]), null);
    assert.equal(toLoadedLifeStages([good[0], { endYear: null, familySize: 3 }, good[2]]), null);
    assert.equal(toLoadedLifeStages(undefined), null);
  });
});

function deepFrozen<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFrozen(child);
  }
  return value;
}
