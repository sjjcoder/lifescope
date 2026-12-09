// lib/theme.ts：畫面顏色的設定值解析與 <head> 裡的防閃爍小程式。執行：npm test
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

import {
  THEME_INIT_SCRIPT,
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
  applyThemeChoice,
  getThemeChoice,
  parseThemeChoice,
  setThemeChoice,
  subscribeThemeChoice,
} from "../lib/theme.ts";

describe("parseThemeChoice", () => {
  test("only exact light / dark are kept", () => {
    assert.equal(parseThemeChoice("light"), "light");
    assert.equal(parseThemeChoice("dark"), "dark");
  });

  test("anything else means follow the system", () => {
    for (const raw of ["system", null, undefined, "", "LIGHT", " dark", '"light"', "1", 1, true, {}, []]) {
      assert.equal(parseThemeChoice(raw), "system", JSON.stringify(raw));
    }
  });
});

describe("THEME_OPTIONS", () => {
  test("three clearly labelled choices", () => {
    assert.deepEqual(THEME_OPTIONS.map((o) => o.label), ["淺色", "深色", "跟隨系統"]);
    assert.deepEqual(THEME_OPTIONS.map((o) => o.value), ["light", "dark", "system"]);
  });
});

/** 在乾淨的 VM 裡跑 <head> 的小程式，回傳它對 <html> 做了什麼 */
function runInitScript(storage: { getItem(key: string): string | null }) {
  const calls: Array<[string, string]> = [];
  const document = {
    documentElement: {
      setAttribute(name: string, value: string) {
        calls.push([name, value]);
      },
    },
  };
  runInNewContext(THEME_INIT_SCRIPT, { localStorage: storage, document });
  return calls;
}

function storageWith(value: string | null) {
  return {
    getItem(key: string) {
      return key === THEME_STORAGE_KEY ? value : null;
    },
  };
}

describe("THEME_INIT_SCRIPT (runs before the first paint)", () => {
  test("applies a saved light or dark choice", () => {
    assert.deepEqual(runInitScript(storageWith("light")), [["data-theme", "light"]]);
    assert.deepEqual(runInitScript(storageWith("dark")), [["data-theme", "dark"]]);
  });

  test("does nothing when nothing valid is saved", () => {
    for (const value of [null, "", "system", "blue", '"><script>', "LIGHT"]) {
      assert.deepEqual(runInitScript(storageWith(value)), [], String(value));
    }
  });

  test("does not throw when localStorage is blocked", () => {
    const blocked = {
      getItem(): string | null {
        throw new Error("SecurityError");
      },
    };
    assert.deepEqual(runInitScript(blocked), []);
  });

  test("reads the same storage key the toggle writes", () => {
    assert.ok(THEME_INIT_SCRIPT.includes(JSON.stringify(THEME_STORAGE_KEY)));
  });
});

describe("applyThemeChoice", () => {
  function fakeRoot() {
    const attrs = new Map<string, string>();
    return {
      attrs,
      setAttribute(name: string, value: string) {
        attrs.set(name, value);
      },
      removeAttribute(name: string) {
        attrs.delete(name);
      },
    };
  }

  test("light / dark set data-theme; system removes it so CSS follows prefers-color-scheme", () => {
    const root = fakeRoot();
    applyThemeChoice("light", root);
    assert.equal(root.attrs.get("data-theme"), "light");
    applyThemeChoice("dark", root);
    assert.equal(root.attrs.get("data-theme"), "dark");
    applyThemeChoice("system", root);
    assert.equal(root.attrs.has("data-theme"), false);
  });
});

// 給 React useSyncExternalStore 用的小 store：選擇、存起來、套到 <html>、通知畫面，以及別的分頁改了要跟著換。
// 以前只測了純函式，這幾個函式沒有任何測試。模組裡的 sessionChoice 與 listeners 是整個檔案共用的，所以測試照順序執行、彼此接續。
describe("theme store (getThemeChoice / setThemeChoice / subscribeThemeChoice)", () => {
  test("on the server (no window) the choice is 'system'", () => {
    assert.equal(typeof (globalThis as { window?: unknown }).window, "undefined");
    assert.equal(getThemeChoice(), "system");
  });

  describe("in the browser", () => {
    class MemoryStorage {
      data = new Map<string, string>();
      getItem(key: string): string | null {
        return this.data.get(key) ?? null;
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
    const storage = new MemoryStorage();
    const attrs = new Map<string, string>();
    const root = {
      setAttribute: (name: string, value: string) => void attrs.set(name, value),
      removeAttribute: (name: string) => void attrs.delete(name),
    };
    const storageListeners = new Set<(e: { key: string | null }) => void>();
    const fakeWindow = {
      addEventListener: (type: string, fn: (e: { key: string | null }) => void) => {
        if (type === "storage") storageListeners.add(fn);
      },
      removeEventListener: (type: string, fn: (e: { key: string | null }) => void) => {
        if (type === "storage") storageListeners.delete(fn);
      },
    };
    /** 別的分頁改了 localStorage：瀏覽器會在這個分頁送出 storage 事件 */
    const fireStorage = (key: string | null) => storageListeners.forEach((fn) => fn({ key }));
    const define = (name: string, value: unknown) =>
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    const useStorage = (value: unknown) => define("localStorage", value);

    let changes = 0;
    let unsubscribe = () => {};
    before(() => {
      define("window", fakeWindow);
      define("document", { documentElement: root });
      useStorage(storage);
      unsubscribe = subscribeThemeChoice(() => {
        changes += 1;
      });
    });
    after(() => {
      unsubscribe();
      for (const name of ["window", "document", "localStorage"]) delete (globalThis as Record<string, unknown>)[name];
    });

    test("choosing light or dark saves it, sets data-theme and tells the page", () => {
      const before = changes;
      setThemeChoice("light");
      assert.equal(storage.getItem(THEME_STORAGE_KEY), "light");
      assert.equal(attrs.get("data-theme"), "light");
      assert.equal(getThemeChoice(), "light");
      setThemeChoice("dark");
      assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");
      assert.equal(attrs.get("data-theme"), "dark");
      assert.equal(changes, before + 2);
    });

    test("follow system removes the saved value and data-theme", () => {
      setThemeChoice("system");
      assert.equal(storage.getItem(THEME_STORAGE_KEY), null);
      assert.equal(attrs.has("data-theme"), false);
      assert.equal(getThemeChoice(), "system");
    });

    test("a change made in another tab is applied here", () => {
      const before = changes;
      storage.setItem(THEME_STORAGE_KEY, "dark"); // 另一個分頁選了深色
      fireStorage(THEME_STORAGE_KEY);
      assert.equal(attrs.get("data-theme"), "dark");
      assert.equal(getThemeChoice(), "dark", "這一頁原本的選擇要讓位給存起來的值");
      assert.equal(changes, before + 1);
    });

    test("storage events for other keys are ignored", () => {
      setThemeChoice("light");
      const before = changes;
      storage.setItem("lifescope_scenarios", "[]");
      fireStorage("lifescope_scenarios");
      assert.equal(attrs.get("data-theme"), "light");
      assert.equal(getThemeChoice(), "light");
      assert.equal(changes, before);
    });

    test("clearing all site data in another tab (key null) goes back to follow system", () => {
      storage.clear();
      fireStorage(null);
      assert.equal(attrs.has("data-theme"), false);
      assert.equal(getThemeChoice(), "system");
    });

    test("when the browser refuses to store it, the choice still holds on this page", () => {
      const blocked = new MemoryStorage();
      blocked.setItem = () => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      };
      useStorage(blocked);
      try {
        assert.doesNotThrow(() => setThemeChoice("dark"));
        assert.equal(getThemeChoice(), "dark");
        assert.equal(attrs.get("data-theme"), "dark");
      } finally {
        useStorage(storage);
      }
    });

    test("when reading storage throws, the stored choice counts as follow system", () => {
      useStorage({
        getItem(): string | null {
          throw new DOMException("The operation is insecure.", "SecurityError");
        },
      });
      try {
        fireStorage(THEME_STORAGE_KEY); // 清掉這一頁的選擇，改讀存起來的值
        assert.equal(getThemeChoice(), "system");
        assert.equal(attrs.has("data-theme"), false);
      } finally {
        useStorage(storage);
      }
    });

    test("unsubscribing removes the storage listener", () => {
      assert.equal(storageListeners.size, 1);
      unsubscribe();
      unsubscribe = () => {};
      assert.equal(storageListeners.size, 0);
      const before = changes;
      fireStorage(THEME_STORAGE_KEY);
      setThemeChoice("light");
      assert.equal(changes, before, "取消訂閱後不再通知");
    });
  });
});
