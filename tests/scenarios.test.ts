// lib/scenarios.ts（存在這台裝置瀏覽器裡的劇本）測試。執行：npm test
//
// 曾經出過的問題：getScenarios() 依 localStorage 原始字串快取解析結果，載入劇本時畫面的 state 和快取共用同一批物件，
// 人生事件又是直接改物件本身。結果「載入 A → 改事件金額 → 另存成 B」時，A 也被寫成 B 的金額。
// 修法有兩層：寫入一律重新讀 localStorage（不碰快取）、載入時先複製（快取整份凍結，誰直接改它都會立刻出錯）。
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import type { BasicParams, MCParams } from "../lib/calculator.ts";
import { calculateProjection } from "../lib/calculator.ts";
import { DEFAULT_BASIC_PARAMS, DEFAULT_HOUSING_PARAMS } from "../lib/defaults.ts";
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
      // 2026-04-30（2c90ae8）：有人生事件、還沒有「開啟人生事件」開關（引擎從 05-01 起把沒有開關的事件當成關閉）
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
    for (const [name, saved] of Object.entries(shapes)) {
      const whenSaved = calculateProjection(saved as unknown as BasicParams);
      const loaded = calculateProjection(toLoadedBasicParams(saved));
      assert.deepEqual(loaded, whenSaved, name);
    }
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
