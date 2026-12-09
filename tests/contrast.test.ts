// 顏色對比與主題一致性。執行：npm test（完整對照表：npm run check:contrast）
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { CHART_AREA_ALPHA, CHART_COLORS, type ChartColorKey } from "../lib/chartTheme.ts";
import {
  CHART_AREA_ALPHA as MEASURED_AREA_ALPHA,
  CSS_PATH,
  GRAPHIC_PAIRS,
  TEXT_TOKENS,
  TOGGLE_ON_TOKENS,
  computeContrast,
  contrastRatio,
  diffLightBlocks,
  parseColor,
  parseThemes,
} from "../scripts/check-contrast.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(CSS_PATH, "utf8");

describe("WCAG contrast math", () => {
  test("black on white is 21:1 and a color on itself is 1:1", () => {
    assert.equal(contrastRatio(parseColor("#000"), parseColor("#ffffff")).toFixed(2), "21.00");
    assert.equal(contrastRatio(parseColor("#777777"), parseColor("#777777")), 1);
  });

  test("known reference pair: #767676 on white is about 4.54:1", () => {
    assert.equal(contrastRatio(parseColor("#767676"), parseColor("#fff")).toFixed(2), "4.54");
  });

  test("parses hex with alpha and rgba()", () => {
    assert.deepEqual(parseColor("rgba(26, 35, 50, 0.8)"), { r: 26, g: 35, b: 50, a: 0.8 });
    assert.equal(parseColor("#00000080").a.toFixed(2), "0.50");
  });
});

describe("light and dark themes in app/globals.css", () => {
  const themes = parseThemes(css);

  test("the three copies of the light theme (system, chosen, print) are identical", () => {
    assert.deepEqual(diffLightBlocks(themes.lightMedia, themes.lightAttr), []);
    assert.deepEqual(diffLightBlocks(themes.lightMedia, themes.lightPrint), []);
    assert.deepEqual(computeContrast(css).lightDiffs, []);
  });

  test("the comparison also covers color-scheme, not only CSS variables", () => {
    assert.equal(themes.lightMedia["color-scheme"], "light");
    // 只把手動「淺色」那份的 color-scheme 改掉，也要被抓到
    const tampered = css.replace(/(:root\[data-theme="light"\]\s*\{\s*color-scheme:\s*)light/, "$1dark");
    assert.notEqual(tampered, css, "測試用的替換沒有生效");
    const t = parseThemes(tampered);
    assert.deepEqual(diffLightBlocks(t.lightMedia, t.lightAttr).map((d) => d.name), ["color-scheme"]);
  });

  test("a last declaration without a semicolon is still compared (browsers apply it)", () => {
    // 在手動「淺色」區塊的 } 前面加一個沒有分號的覆寫
    const tampered = css.replace(/(:root\[data-theme="light"\]\s*\{[^}]*?;)(\s*\})/, "$1\n  color-scheme: dark$2");
    assert.notEqual(tampered, css, "測試用的替換沒有生效");
    const t = parseThemes(tampered);
    assert.equal(t.lightAttr["color-scheme"], "dark");
    assert.deepEqual(diffLightBlocks(t.lightMedia, t.lightAttr).map((d) => d.name), ["color-scheme"]);
  });

  test("the light theme only overrides variables that the dark theme defines", () => {
    for (const name of Object.keys(themes.lightMedia)) {
      assert.ok(name in themes.dark, `${name} 只出現在淺色主題，深色主題沒有`);
    }
  });

  test("every text color and background used in components is redefined for the light theme", () => {
    for (const name of [...TEXT_TOKENS, "--bg-primary", "--bg-secondary", "--bg-card", "--bg-glass", "--bg-nav", "--bg-tooltip"]) {
      assert.ok(name in themes.lightMedia, `${name} 在淺色主題沒有重新定義`);
    }
  });

  test("every text/background pair is at least 4.5:1 and chart lines at least 3:1, in both themes", () => {
    const { rows } = computeContrast(css);
    const failed = rows
      .filter((r) => !r.pass)
      .map((r) => `${r.where} / ${r.fg}: 深色 ${r.dark.toFixed(2)}、淺色 ${r.light.toFixed(2)}（需要 ${r.threshold}）`);
    assert.deepEqual(failed, []);
    assert.ok(rows.length > 100, "檢查清單不應該是空的");
  });
});

/** globals.css 裡某個選擇器的宣告（選擇器清單裡有它就算；@media 裡的規則也找得到） */
function declarationsOf(cssText: string, selector: string): Record<string, string> {
  const css = cssText.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].split(",").map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    const out: Record<string, string> = {};
    for (const chunk of m[2].split(";")) {
      const d = chunk.trim().match(/^([\w-]+)\s*:\s*([\s\S]+)$/);
      if (d) out[d[1]] = d[2].trim();
    }
    return out;
  }
  throw new Error(`globals.css 找不到 ${selector}`);
}

// 按鈕的外框、滑桿的軌道、選中的分頁：看得出「這裡有一個可以按、可以拉的東西」，和圖表線一樣要 ≥ 3:1（WCAG 1.4.11）。
// 曾經的問題：次要按鈕用 --border-subtle（1.15～1.28:1）、滑桿軌道和捲軸共用 --bg-elevated（深色 1.2:1）、
// 選中的分頁邊框是 --border-accent（不到 2.1:1），三者都沒有列進 GRAPHIC_PAIRS，所以檢查從來沒量過。
describe("control outlines and slider tracks are measured", () => {
  const CONTROL_COLORS: Array<{ selector: string; property: string; why: string }> = [
    { selector: ".btn-secondary", property: "border", why: "次要按鈕外框" },
    { selector: 'input[type="range"]::-webkit-slider-runnable-track', property: "background", why: "滑桿軌道（Chrome、Safari）" },
    { selector: 'input[type="range"]::-moz-range-track', property: "background", why: "滑桿軌道（Firefox）" },
    { selector: ".tab-button.active", property: "border-color", why: "選中的分頁邊框" },
  ];
  const { rows } = computeContrast(css);

  for (const { selector, property, why } of CONTROL_COLORS) {
    test(`${why} uses a color that GRAPHIC_PAIRS measures at ≥ 3:1`, () => {
      const value = declarationsOf(css, selector)[property] ?? "";
      const token = value.match(/var\((--[\w-]+)\)/)?.[1];
      assert.ok(token, `${selector} 的 ${property} 要用 CSS 變數：${value}`);
      const measured = rows.filter((r) => r.kind === "graphic" && r.fg === token);
      assert.ok(measured.length > 0, `${token} 沒有列進 scripts/check-contrast.mjs 的 GRAPHIC_PAIRS`);
      for (const r of measured) assert.ok(r.pass, `${r.where}：深色 ${r.dark.toFixed(2)}、淺色 ${r.light.toFixed(2)}`);
    });
  }

  test("the scrollbar keeps --bg-elevated; only the slider track changed", () => {
    assert.match(declarationsOf(css, "*")["scrollbar-color"] ?? "", /var\(--bg-elevated\)/);
    assert.ok(GRAPHIC_PAIRS.some((p) => p.fg === "--slider-track"));
  });

  // 曾經的問題：焦點框只掛在 .chip-button，選中的 chip 沒有那個 class，焦點框變回瀏覽器預設的樣子
  test("selected and unselected chips share the same 2px focus outline", () => {
    assert.match(declarationsOf(css, ".chip-size:focus-visible").outline ?? "", /^2px solid var\(--accent-primary\)$/);
    assert.match(declarationsOf(css, ".chip-button:focus-visible").outline ?? "", /^2px solid var\(--accent-primary\)$/);
  });
});

// 圖表畫在 canvas 上：顏色不經過元件的 style／fill，上面的原始碼掃描看不到，所以每一個顏色都要經過 lib/chartTheme.ts 的 CHART_COLORS，
// 並在這裡確認它量過。曾經的問題（審查第 7 條第 6 點）：圖表文字的顏色散在各元件裡，格線用的 --border-subtle 從來沒量過。
describe("chart colors drawn on the canvas are measured", () => {
  const { rows } = computeContrast(css);
  const themes = parseThemes(css);
  const entries = Object.entries(CHART_COLORS) as Array<[ChartColorKey, (typeof CHART_COLORS)[ChartColorKey]]>;

  test("canvas text colors are checked text colors (≥ 4.5:1 on every common surface, the card and the label halo included)", () => {
    for (const [key, spec] of entries.filter(([, s]) => s.kind === "text")) {
      assert.ok(TEXT_TOKENS.includes(spec.cssVar), `${key} 用的 ${spec.cssVar} 不在 TEXT_TOKENS`);
    }
  });

  test("canvas lines and grid lines are in GRAPHIC_PAIRS and pass 3:1 in both themes", () => {
    for (const [key, spec] of entries.filter(([, s]) => s.kind === "line")) {
      const measured = rows.filter((r) => r.kind === "graphic" && r.fg === spec.cssVar);
      assert.ok(measured.length > 0, `${key} 用的 ${spec.cssVar} 沒有列進 GRAPHIC_PAIRS`);
      for (const r of measured) assert.ok(r.pass, `${r.where}：深色 ${r.dark.toFixed(2)}、淺色 ${r.light.toFixed(2)}`);
    }
    assert.ok(GRAPHIC_PAIRS.some((p) => p.fg === "--chart-grid"), "格線要量");
  });

  test("areas and halos are colors both themes define", () => {
    for (const [key, spec] of entries.filter(([, s]) => s.kind === "fill")) {
      assert.ok(spec.cssVar in themes.dark && spec.cssVar in themes.lightMedia, `${key}：${spec.cssVar}`);
    }
  });

  test("the gradient strengths measured by check-contrast are the ones the chart draws", () => {
    assert.deepEqual({ ...MEASURED_AREA_ALPHA }, { ...CHART_AREA_ALPHA });
  });

  test("chart components take canvas colors only from lib/chartTheme.ts", () => {
    const dir = join(ROOT, "components", "charts");
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
      const source = readFileSync(join(dir, name), "utf8").replace(/\/\/.*$/gm, "");
      assert.doesNotMatch(source, /#[0-9a-f]{3,8}\b|\brgba?\(/i, `${name} 寫死了顏色`);
      assert.doesNotMatch(source, /getPropertyValue|getComputedStyle/, `${name} 自己讀 CSS 變數，要改用 readChartColors()`);
    }
  });
});

// 對比檢查只量 globals.css 裡的變數。元件裡若直接寫死顏色（text-red-400、#f87171），
// 或拿沒量過的變數當字色，上面的檢查就形同虛設，所以這裡掃一遍原始碼。
describe("components only use checked colors for text", () => {
  const ALLOWED_TEXT_VARS = new Set([
    ...TEXT_TOKENS,
    "--text-on-gradient", // 只用在亮綠漸層按鈕與標誌上（SPECIAL_PAIRS 有量）
    "--bg-primary", // 只用在實心強調色按鈕上的字（SPECIAL_PAIRS 有量）
  ]);

  function listSources(dir: string): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) out.push(...listSources(full));
      else if (full.endsWith(".tsx")) out.push(full);
    }
    return out;
  }

  // 分享預覽圖（opengraph-image.tsx）是伺服器產生的固定圖片，不跟主題，不檢查
  const files = [...listSources(join(ROOT, "app")), ...listSources(join(ROOT, "components"))].filter(
    (f) => !f.endsWith("opengraph-image.tsx"),
  );

  const PALETTE = "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";
  const RULES: Array<{ why: string; re: RegExp }> = [
    // Tailwind 調色盤的字色：淺色主題下多半不到 4.5:1
    { why: "Tailwind 調色盤字色", re: new RegExp(`\\btext-(?:${PALETTE})-\\d{2,3}\\b|\\btext-(?:white|black)\\b`) },
    // style 或屬性裡寫死的字色：color: "#f87171"、fill: 'rgb(…)'、color: "lightcoral"（只放行 var(…)、inherit、currentColor 這類）
    { why: "寫死的字色", re: /(?<![\w-])(?:color|fill)\s*[:=]\s*\{?\s*["'`](?!var\(|inherit|currentColor|transparent|none|url\()[^"'`]+["'`]/ },
    // 文字底下的半透明調色盤底色（bg-red-500/20、bg-red-500/[0.2]）：Tailwind 4 的調色盤和 globals.css 量的顏色不同，要用 --bg-*-soft
    { why: "Tailwind 調色盤半透明底色", re: new RegExp(`\\bbg-(?:${PALETTE})-\\d{2,3}\\/(?:\\d+|\\[[^\\]]+\\])`) },
  ];

  /**
   * 把跨行的運算式併成一行再掃（回傳每一段的起始行號與內容）。
   * 上一行以 : ? = 結尾、或下一行以 ? : 開頭，就是同一個運算式，例如
   *   color:
   *     ok ? "var(--text-success)" : "var(--accent-danger)",
   * 曾經的問題：一行一行掃，這種寫法的字色整個看不到。
   */
  function logicalLines(source: string): Array<{ line: number; text: string }> {
    const out: Array<{ line: number; text: string }> = [];
    source.split(/\r?\n/).forEach((raw, i) => {
      const text = raw.trim();
      const prev = out[out.length - 1];
      if (prev && text !== "" && (/[:?=]$/.test(prev.text) || /^[?:]/.test(text))) prev.text += ` ${text}`;
      else out.push({ line: i + 1, text });
    });
    return out;
  }

  /**
   * 畫字的 SVG／圖表元素（<Label>、<text>、<tspan>）的 fill 就是字色，整個檔案一起比對（屬性常常換行寫）。
   * 其他元素的 fill 是面積或線條的顏色（例如扇形圖色帶 --chart-band-*，在 check-contrast 當底色層量），不當成字色。
   */
  function textElementFills(source: string): Array<{ line: number; value: string }> {
    return [...source.matchAll(/<(?:Label|text|tspan)\b[^>]*?\bfill=\{?\s*["'`]([^"'`]*)["'`]/g)].map((m) => ({
      line: source.slice(0, m.index).split("\n").length,
      value: m[1],
    }));
  }

  /**
   * Tailwind 任意值 text-[…]：Tailwind 會把它當成字級或字色。字級（text-[15px]、text-[length:…]、clamp/calc）放行；
   * 字色只准用 var(--…)（含 text-[color:var(--…)]），變數本身交給 findUncheckedTextVars 檢查；其他（#f87171、lightcoral、rgb(…)）都擋。
   */
  function findArbitraryTextColors(line: string): string[] {
    const problems: string[] = [];
    for (const m of line.matchAll(/\btext-\[([^\]]+)\]/g)) {
      const inner = m[1];
      const isSize = /^(?:length:|[\d.]+(?:px|rem|em|%|vw|vh|ch)?$|(?:clamp|calc|min|max)\()/.test(inner);
      const isVar = /^(?:color:)?var\(--[\w-]+\)$/.test(inner);
      if (!isSize && !isVar) problems.push(`Tailwind 任意值字色：${m[0]}`);
    }
    return problems;
  }

  /** 一行原始碼裡違規的地方（沒有就是空陣列） */
  function findHardCodedColors(line: string): string[] {
    return [
      ...RULES.flatMap(({ why, re }) => {
        const m = line.match(re);
        return m ? [`${why}：${m[0]}`] : [];
      }),
      ...findArbitraryTextColors(line),
    ];
  }

  /** 一行原始碼裡拿來當字色、但不在量過清單裡的 CSS 變數 */
  function findUncheckedTextVars(line: string): string[] {
    // style={{ color: … }}、color="…"（StatCard）、圖表標籤的 fill: …、Tailwind 的 text-[var(--…)]／text-[color:var(--…)]
    const exprs = [
      ...[...line.matchAll(/(?<![\w-])color\s*[:=]\s*\{?([^,;}]*)/g)].map((m) => m[1]),
      ...[...line.matchAll(/(?<![\w-])fill:\s*([^,;}]*)/g)].map((m) => m[1]),
      ...[...line.matchAll(/\btext-\[(?:color:)?(var\(--[\w-]+\))\]/g)].map((m) => m[1]),
    ];
    // text-[color:var(--…)] 也會被上面的 color: 規則再抓一次，去掉重複
    const names = exprs.flatMap((expr) => [...expr.matchAll(/var\((--[\w-]+)\)/g)].map((v) => v[1]));
    return [...new Set(names)].filter((name) => !ALLOWED_TEXT_VARS.has(name));
  }

  /** 整個檔案裡寫死的字色（含跨行的運算式與畫字元素的 fill），每一筆是「行號 說明」 */
  function hardCodedColorsIn(source: string): string[] {
    return [
      ...logicalLines(source).flatMap(({ line, text }) => findHardCodedColors(text).map((p) => `${line} ${p}`)),
      ...textElementFills(source)
        .filter(({ value }) => !/^(?:var\(--[\w-]+\)|inherit|currentColor)$/.test(value.trim()))
        .map(({ line, value }) => `${line} 畫字元素寫死的 fill：${value}`),
    ];
  }

  /** 整個檔案裡拿來當字色、但不在量過清單裡的 CSS 變數，每一筆是「行號 變數」 */
  function uncheckedTextVarsIn(source: string): string[] {
    return [
      ...logicalLines(source).flatMap(({ line, text }) => findUncheckedTextVars(text).map((name) => `${line} ${name}`)),
      ...textElementFills(source).flatMap(({ line, value }) =>
        [...value.matchAll(/var\((--[\w-]+)\)/g)].map((v) => v[1]).filter((name) => !ALLOWED_TEXT_VARS.has(name)).map((name) => `${line} ${name}`),
      ),
    ];
  }

  test("the scanners catch the patterns they are meant to catch", () => {
    for (const bad of [
      'className="text-red-400"',
      'className="font-bold text-white"',
      'className="text-[#f87171]"',
      'className="hover:text-[rgb(248,113,113)]"',
      'className="text-[color:#f87171]"',
      'className="text-[lightcoral]"',
      'style={{ color: "#f87171" }}',
      'style={{ color: "lightcoral" }}',
      "label={{ fill: 'rgba(248,113,113,1)' }}",
      'className="bg-red-500/20 hover:bg-red-500/30"',
      'className="bg-red-500/[0.2]"',
    ]) {
      assert.notDeepEqual(findHardCodedColors(bad), [], bad);
    }
    for (const ok of [
      'className="text-sm text-[15px] text-[1.0625rem] text-right"',
      'className="hover:!text-[var(--text-danger)] bg-[var(--bg-danger-soft)]"',
      'className="text-[color:var(--text-danger)]"',
      'style={{ color: "var(--text-secondary)", borderColor: "#ccc", backgroundColor: "rgba(0,0,0,0.1)" }}',
      'className="peer-checked:bg-emerald-500"',
    ]) {
      assert.deepEqual(findHardCodedColors(ok), [], ok);
    }
    assert.deepEqual(findUncheckedTextVars('style={{ color: "var(--accent-danger)" }}'), ["--accent-danger"]);
    assert.deepEqual(findUncheckedTextVars("style={{ color: ok ? 'var(--text-success)' : 'var(--bg-card)' }}"), ["--bg-card"]);
    assert.deepEqual(findUncheckedTextVars('className="text-[var(--border-subtle)]"'), ["--border-subtle"]);
    assert.deepEqual(findUncheckedTextVars('className="text-[color:var(--bg-card)]"'), ["--bg-card"]);
    assert.deepEqual(findUncheckedTextVars('className="text-[color:var(--text-danger)]"'), []);
    assert.deepEqual(findUncheckedTextVars('style={{ color: "var(--text-primary)", background: "var(--bg-card)" }}'), []);
  });

  // 曾經的盲點：一行一行掃，字色寫成跨行的三元式、或 <Label> 的 fill 換行寫，都看不到。
  test("multi-line expressions and text element fills are scanned too", () => {
    const multiLineTernary = 'style={{\n  color:\n    ok ? "var(--text-success)" : "var(--accent-danger)",\n}}';
    assert.deepEqual(uncheckedTextVarsIn(multiLineTernary), ["2 --accent-danger"]);
    const leadingOperators = "const s = {\n  color: ok\n    ? 'var(--text-success)'\n    : 'var(--bg-card)',\n};";
    assert.deepEqual(uncheckedTextVarsIn(leadingOperators), ["2 --bg-card"]);
    assert.notDeepEqual(hardCodedColorsIn('style={{\n  color:\n    "#f87171",\n}}'), []);

    const label = '<Label\n  value="0 元"\n  fill="var(--accent-danger)"\n/>';
    assert.deepEqual(uncheckedTextVarsIn(label), ["1 --accent-danger"]);
    assert.notDeepEqual(hardCodedColorsIn('<text\n  x={4}\n  fill={"#f87171"}\n>'), []);
    assert.deepEqual(uncheckedTextVarsIn('<Label value="x" fill="var(--text-primary)" />'), []);
    // 面積、線條的 fill 不是字色
    assert.deepEqual(uncheckedTextVarsIn('<Area dataKey="p90" fill="var(--chart-band-outer)" />'), []);
    assert.deepEqual(hardCodedColorsIn('<Area dataKey="p90" fill="var(--chart-band-outer)" />'), []);
    // 一般的換行（沒有接續運算子）不會把下一行併進來
    assert.deepEqual(uncheckedTextVarsIn('<StatCard color="var(--accent-secondary)"\n/>\n<div style={{ background: "var(--accent-primary-dim)" }} />'), []);
  });

  test("no hard-coded text colors or palette tints in app/ and components/", () => {
    const problems: string[] = [];
    for (const file of files) {
      for (const p of hardCodedColorsIn(readFileSync(file, "utf8"))) problems.push(`${relative(ROOT, file)}:${p}`);
    }
    assert.deepEqual(problems, []);
  });

  test("text colors from CSS variables are all in the checked list", () => {
    const problems: string[] = [];
    for (const file of files) {
      for (const p of uncheckedTextVarsIn(readFileSync(file, "utf8"))) problems.push(`${relative(ROOT, file)}:${p}`);
    }
    assert.deepEqual(problems, []);
  });

  // 開關打開時的軌道、勾選框的勾選底色：Tailwind 調色盤（bg-emerald-500、accent-amber-500）量不到，
  // 淺色主題下琥珀、翠綠連白色圓鈕都不到 3:1。只准用 globals.css 的 --toggle-on-*，而且要列在 TOGGLE_ON_TOKENS 裡（才有量）。
  test("switches and checkboxes only use measured theme colors", () => {
    const paletteSwitch = new RegExp(`\\b(?:peer-checked:bg|accent)-(?:${PALETTE})-\\d{2,3}\\b`);
    assert.ok(paletteSwitch.test('className="peer-checked:bg-emerald-500"'));
    assert.ok(paletteSwitch.test('className="w-5 h-5 accent-emerald-500"'));
    assert.ok(!paletteSwitch.test('className="peer-checked:bg-[var(--toggle-on-amber)] accent-[var(--accent-success)]"'));

    const problems: string[] = [];
    const used = new Set<string>();
    for (const file of files) {
      readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
        const m = line.match(paletteSwitch);
        if (m) problems.push(`${relative(ROOT, file)}:${i + 1} Tailwind 調色盤的開關／勾選框顏色：${m[0]}`);
        for (const v of line.matchAll(/--toggle-on-[\w-]+/g)) {
          used.add(v[0]);
          if (!TOGGLE_ON_TOKENS.includes(v[0])) problems.push(`${relative(ROOT, file)}:${i + 1} ${v[0]} 不在 TOGGLE_ON_TOKENS（沒有量對比）`);
        }
      });
    }
    assert.deepEqual(problems, []);
    assert.ok(used.size > 0, "應該找得到元件用 --toggle-on-*");
  });
});
