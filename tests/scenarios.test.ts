// lib/scenarios.ts（存在這台裝置瀏覽器裡的劇本）測試。執行：npm test
//
// 曾經出過的問題：getScenarios() 依 localStorage 原始字串快取解析結果，載入劇本時畫面的 state 和快取共用同一批物件，
// 人生事件又是直接改物件本身。結果「載入 A → 改事件金額 → 另存成 B」時，A 也被寫成 B 的金額。
// 修法有兩層：寫入一律重新讀 localStorage（不碰快取）、載入時先複製（快取整份凍結，誰直接改它都會立刻出錯）。
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import type { BasicParams } from "../lib/calculator.ts";
import {
  canSaveMore,
  cloneScenario,
  deleteScenario,
  getScenarios,
  saveScenario,
  subscribeScenarios,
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

    // 畫面用 useSyncExternalStore 拿到的清單，再照 page.tsx 的 handleLoad 載入 A
    const [savedA] = getScenarios();
    const loaded = cloneScenario(savedA);
    const state: BasicParams = { frictionRate: 0.3, ...loaded.params };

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
    storage.setItem("lifescope_scenarios", JSON.stringify([{ id: "x", name: "壞的" }, { id: "y", name: "好的", params: {} }]));
    assert.deepEqual(getScenarios().map((s) => s.name), ["好的"]);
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
