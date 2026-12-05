// lib/theme.ts：畫面顏色的設定值解析與 <head> 裡的防閃爍小程式。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

import { THEME_INIT_SCRIPT, THEME_OPTIONS, THEME_STORAGE_KEY, applyThemeChoice, parseThemeChoice } from "../lib/theme.ts";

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
