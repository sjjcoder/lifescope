// lib/chartTheme.ts：canvas 圖表讀主題顏色、退回值與主題切換的訂閱。執行：npm test
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CHART_COLORS,
  CHART_FONT_FALLBACK,
  CHART_FONT_SIZE,
  CHART_THEME_MEDIA_QUERIES,
  parseCssColor,
  readChartColors,
  readChartFontFamily,
  resolveChartColors,
  subscribeChartTheme,
  withAlpha,
  type ChartColorKey,
} from "../lib/chartTheme.ts";
import { setThemeChoice } from "../lib/theme.ts";
import { CSS_PATH, parseThemes } from "../scripts/check-contrast.mjs";

const KEYS = Object.keys(CHART_COLORS) as ChartColorKey[];
const themes = parseThemes(readFileSync(CSS_PATH, "utf8"));
const normalize = (value: string) => value.replace(/\s+/g, "").toLowerCase();

describe("reading theme colors for the canvas", () => {
  test("with nothing to read (server, tests) every color falls back", () => {
    const colors = resolveChartColors(null);
    for (const key of KEYS) assert.equal(colors[key], CHART_COLORS[key].fallback, key);
    assert.deepEqual(readChartColors(), colors, "沒有 document 時 readChartColors 也用退回值");
  });

  test("values read from CSS are trimmed and used; empty ones fall back one by one", () => {
    const colors = resolveChartColors((name) => (name === "--accent-primary" ? "  #0B6158 " : name === "--chart-grid" ? "   " : ""));
    assert.equal(colors.primary, "#0B6158");
    assert.equal(colors.grid, CHART_COLORS.grid.fallback);
    assert.equal(colors.axisText, CHART_COLORS.axisText.fallback);
  });

  test("a reader that throws falls back instead of breaking the chart", () => {
    const colors = resolveChartColors(() => {
      throw new Error("boom");
    });
    for (const key of KEYS) assert.equal(colors[key], CHART_COLORS[key].fallback, key);
  });

  test("each fallback is the dark theme value in globals.css (the colors the contrast check measured)", () => {
    for (const key of KEYS) {
      const { cssVar, fallback } = CHART_COLORS[key];
      const value = themes.dark[cssVar];
      assert.ok(value, `${cssVar} 不在深色主題`);
      assert.equal(normalize(fallback), normalize(value), `${key}（${cssVar}）的退回值和 globals.css 不一樣`);
    }
  });

  test("every chart color is also defined for the light theme", () => {
    for (const key of KEYS) assert.ok(CHART_COLORS[key].cssVar in themes.lightMedia, `${CHART_COLORS[key].cssVar} 在淺色主題沒有重新定義`);
  });

  test("every fallback is a color the canvas understands", () => {
    for (const key of KEYS) assert.ok(parseCssColor(CHART_COLORS[key].fallback), key);
  });

  test("text drawn on the canvas is at least 14px (any text, including chart axes)", () => {
    for (const [name, size] of Object.entries(CHART_FONT_SIZE)) assert.ok(size >= 14, `${name}: ${size}px`);
  });

  test("the font family falls back when there is no element", () => {
    assert.equal(readChartFontFamily(null), CHART_FONT_FALLBACK);
  });
});

describe("withAlpha (gradient areas)", () => {
  test("hex and rgb() colors get the alpha", () => {
    assert.equal(withAlpha("#00D4AA", 0.25, "#000"), "rgba(0, 212, 170, 0.25)");
    assert.equal(withAlpha("#0b6", 1, "#000"), "rgba(0, 187, 102, 1)");
    assert.equal(withAlpha("rgba(96, 165, 250, 0.5)", 0.5, "#000"), "rgba(96, 165, 250, 0.25)");
    assert.equal(withAlpha("rgb(0 212 170 / 50%)", 1, "#000"), "rgba(0, 212, 170, 0.5)");
    assert.equal(withAlpha("#00D4AA", 0, "#000"), "rgba(0, 212, 170, 0)");
  });

  test("an unreadable color uses the fallback, and two unreadable colors are transparent", () => {
    assert.equal(withAlpha("var(--x)", 0.5, "#FFFFFF"), "rgba(255, 255, 255, 0.5)");
    assert.equal(withAlpha("", 0.5, "nope"), "rgba(0, 0, 0, 0)");
  });

  test("alpha is kept between 0 and 1", () => {
    assert.equal(withAlpha("#000000", 2, "#000"), "rgba(0, 0, 0, 1)");
    assert.equal(withAlpha("#000000", -1, "#000"), "rgba(0, 0, 0, 0)");
  });
});

describe("subscribeChartTheme", () => {
  test("on the server it does nothing", () => {
    assert.equal(typeof (globalThis as { window?: unknown }).window, "undefined");
    const unsubscribe = subscribeChartTheme(() => assert.fail("不該通知"));
    assert.doesNotThrow(unsubscribe);
  });

  describe("in the browser", () => {
    type Listener = () => void;
    const windowListeners = new Map<string, Set<Listener>>();
    const mediaListeners = new Map<string, Set<Listener>>();
    const attrs = new Map<string, string>();
    const define = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    const fakeWindow = {
      addEventListener: (type: string, fn: Listener) => {
        if (!windowListeners.has(type)) windowListeners.set(type, new Set());
        windowListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: Listener) => windowListeners.get(type)?.delete(fn),
      matchMedia: (query: string) => {
        if (!mediaListeners.has(query)) mediaListeners.set(query, new Set());
        const set = mediaListeners.get(query)!;
        return {
          addEventListener: (_type: "change", fn: Listener) => set.add(fn),
          removeEventListener: (_type: "change", fn: Listener) => set.delete(fn),
        };
      },
    };
    const fire = (type: string) => windowListeners.get(type)?.forEach((fn) => fn());
    const fireMedia = (query: string) => mediaListeners.get(query)?.forEach((fn) => fn());
    const total = () => [...windowListeners.values(), ...mediaListeners.values()].reduce((sum, set) => sum + set.size, 0);

    let changes = 0;
    let unsubscribe = () => {};
    before(() => {
      define("window", fakeWindow);
      define("document", {
        documentElement: { setAttribute: (n: string, v: string) => void attrs.set(n, v), removeAttribute: (n: string) => void attrs.delete(n) },
      });
      define("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
      unsubscribe = subscribeChartTheme(() => {
        changes += 1;
      });
    });
    after(() => {
      unsubscribe();
      for (const name of ["window", "document", "localStorage"]) delete (globalThis as Record<string, unknown>)[name];
    });

    test("choosing light or dark in the navbar redraws the chart, after data-theme is set", () => {
      const before = changes;
      setThemeChoice("light");
      assert.equal(attrs.get("data-theme"), "light");
      assert.equal(changes, before + 1);
    });

    test("the system switching light/dark (follow system) and printing also redraw it", () => {
      assert.deepEqual([...CHART_THEME_MEDIA_QUERIES], ["(prefers-color-scheme: light)", "print"]);
      const before = changes;
      fireMedia("(prefers-color-scheme: light)");
      fireMedia("print");
      fire("beforeprint");
      fire("afterprint");
      assert.equal(changes, before + 4);
    });

    test("unsubscribing removes every listener", () => {
      assert.ok(total() > 0);
      unsubscribe();
      unsubscribe = () => {};
      assert.equal(total(), 0, "storage、媒體查詢、列印的監聽都要拿掉");
      const before = changes;
      setThemeChoice("dark");
      fireMedia("print");
      assert.equal(changes, before);
    });
  });
});
