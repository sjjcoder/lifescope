#!/usr/bin/env node
// 顏色對比檢查：從 app/globals.css 讀出深色、淺色兩套顏色，用 WCAG 2 的公式算每一組「文字／底色」的對比，
// 任何一組低於 4.5:1 就失敗（exit 1）。圖表的線條是圖形不是文字，門檻是 3:1（WCAG 1.4.11）。
// 執行：npm run check:contrast（印出完整對照表）；npm test 也會跑同一份清單（tests/contrast.test.ts）。
// 不需要安裝任何套件，只用 Node 內建模組。
//
// 怎麼算：
// - 相對亮度與對比公式照 WCAG 2.2（sRGB 線性化門檻 0.04045）。
// - 半透明的底（毛玻璃卡片、提示框淡底、首頁光暈）照瀏覽器的方式一層一層疊上去，再拿疊出來的顏色算。
// - 漸層（大標題的漸層字、主要按鈕）每一個色標都要過。
// - 「文字 × 底色」用矩陣：每一種文字顏色放在每一種常見底色上都要過，不只檢查目前剛好用到的組合，
//   以後元件換個位置放也不會掉到 4.5 以下（少數特別濃的底色例外，見 ON_SELECTED、ON_HERO_GLOW）。
//   另外再列出只出現在特定地方的組合（彩色淡底的提示框等）。

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SCRIPT_PATH), "..");
export const CSS_PATH = join(ROOT, "app", "globals.css");

export const TEXT_MIN = 4.5;
export const GRAPHIC_MIN = 3;

// ---------- 讀 CSS ----------

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * 區塊裡的每一個宣告（CSS 變數，加上 color-scheme 這類一般屬性：兩份淺色設定要連它們一起比對）
 * @param {string} body
 * @returns {Record<string, string>}
 */
function parseDeclarations(body) {
  /** @type {Record<string, string>} */
  const vars = {};
  // 用分號切開：最後一個宣告可以沒有分號（瀏覽器照樣採用），這裡也要讀得到。這幾個區塊的值裡不會有分號。
  for (const chunk of body.split(";")) {
    const m = chunk.trim().match(/^(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([\s\S]+)$/);
    if (m) vars[m[1]] = m[2].trim();
  }
  return vars;
}

/**
 * 從 globals.css 取出三段顏色：
 * - dark：第一個含 --bg-primary 的 :root（預設，也是深色）
 * - lightMedia：@media (prefers-color-scheme: light) 裡的 :root:not([data-theme="dark"])
 * - lightAttr：:root[data-theme="light"]
 * 淺色只寫有改的變數，沒寫的沿用 :root（例如主要按鈕的漸層）。
 */
export function parseThemes(cssText) {
  const css = stripComments(cssText);
  const rootBlocks = [...css.matchAll(/(^|[\s}]):root\s*\{([^}]*)\}/g)].map((m) => m[2]);
  const darkBody = rootBlocks.find((b) => b.includes("--bg-primary"));
  const mediaMatch = css.match(
    /@media\s*\(\s*prefers-color-scheme\s*:\s*light\s*\)\s*\{\s*:root:not\(\[data-theme=["']dark["']\]\)\s*\{([^}]*)\}\s*\}/,
  );
  const attrMatch = css.match(/:root\[data-theme=["']light["']\]\s*\{([^}]*)\}/);
  const printMatch = css.match(/@media\s+print\s*\{\s*:root\s*,\s*:root\[data-theme=["']dark["']\]\s*\{([^}]*)\}\s*\}/);
  if (!darkBody) throw new Error("globals.css 找不到含 --bg-primary 的 :root 區塊");
  if (!mediaMatch) throw new Error('globals.css 找不到 @media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) { … } }');
  if (!attrMatch) throw new Error('globals.css 找不到 :root[data-theme="light"] { … }');
  if (!printMatch) throw new Error('globals.css 找不到 @media print { :root, :root[data-theme="dark"] { … } }');
  const dark = parseDeclarations(darkBody);
  const lightMedia = parseDeclarations(mediaMatch[1]);
  const lightAttr = parseDeclarations(attrMatch[1]);
  const lightPrint = parseDeclarations(printMatch[1]);
  return { dark, lightMedia, lightAttr, lightPrint, light: { ...dark, ...lightMedia } };
}

/** 兩段淺色設定不一樣的地方（變數名稱與兩邊的值）；一模一樣時回傳空陣列 */
export function diffLightBlocks(lightMedia, lightAttr) {
  const names = new Set([...Object.keys(lightMedia), ...Object.keys(lightAttr)]);
  const diffs = [];
  for (const name of [...names].sort()) {
    const a = lightMedia[name];
    const b = lightAttr[name];
    if (normalize(a) !== normalize(b)) diffs.push({ name, media: a ?? "（沒寫）", attr: b ?? "（沒寫）" });
  }
  return diffs;
}

function normalize(value) {
  return value === undefined ? undefined : value.replace(/\s+/g, "").toLowerCase();
}

// ---------- 顏色 ----------

/** "#RGB"、"#RRGGBB"、"#RRGGBBAA"、"rgb(…)"、"rgba(…)" → { r, g, b, a }（r/g/b 0–255，a 0–1） */
export function parseColor(text) {
  const s = text.trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) {
    const [r, g, b] = m[1].split("").map((c) => parseInt(c + c, 16));
    return { r, g, b, a: 1 };
  }
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) {
    const n = m[1];
    return {
      r: parseInt(n.slice(0, 2), 16),
      g: parseInt(n.slice(2, 4), 16),
      b: parseInt(n.slice(4, 6), 16),
      a: m[2] ? parseInt(m[2], 16) / 255 : 1,
    };
  }
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  throw new Error(`看不懂的顏色：${text}`);
}

/** 漸層裡的每一個顏色；不是漸層就回傳 [這個顏色] */
function colorsIn(value) {
  if (/gradient\(/.test(value)) {
    const found = value.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? [];
    if (found.length === 0) throw new Error(`漸層裡找不到顏色：${value}`);
    return found.map(parseColor);
  }
  return [parseColor(value)];
}

function resolveValue(vars, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`變數互相參照：${[...seen, name].join(" → ")}`);
  const value = vars[name];
  if (value === undefined) throw new Error(`找不到變數 ${name}`);
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolveValue(vars, ref[1], new Set([...seen, name])) : value;
}

/** 一層顏色：變數名稱（"--bg-glass"）、字面顏色（"rgba(…)"），或 { color, alpha }（整層再乘上透明度，例如 opacity-20 的光暈、color-mix 3% 的淡底） */
function layerColors(vars, layer) {
  if (typeof layer === "object") {
    return layerColors(vars, layer.color).map((c) => ({ ...c, a: c.a * layer.alpha }));
  }
  return colorsIn(layer.startsWith("--") ? resolveValue(vars, layer) : layer);
}

/** 半透明的 top 疊在不透明的 bottom 上（瀏覽器在 sRGB 數值上做 alpha 混合） */
function over(top, bottom) {
  const a = top.a;
  return {
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
    a: 1,
  };
}

/** 從最底層往上疊；任何一層是漸層就展開成多種結果 */
function flatten(vars, layers) {
  let results = layerColors(vars, layers[0]).map((c) => {
    if (c.a < 1) throw new Error(`最底層必須是不透明的顏色：${JSON.stringify(layers[0])}`);
    return c;
  });
  for (const layer of layers.slice(1)) {
    const tops = layerColors(vars, layer);
    results = results.flatMap((bottom) => tops.map((top) => over(top, bottom)));
  }
  return results;
}

function channel(v) {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance({ r, g, b }) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(c1, c2) {
  const l1 = luminance(c1);
  const l2 = luminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** 文字（可能是漸層、可能半透明）放在疊好的底色上：所有組合裡最差的那個對比 */
function worstRatio(vars, fg, bgLayers) {
  const bgs = flatten(vars, bgLayers);
  const fgs = layerColors(vars, fg);
  let worst = Infinity;
  for (const bg of bgs) {
    for (const f of fgs) {
      const solid = f.a < 1 ? over(f, bg) : f;
      worst = Math.min(worst, contrastRatio(solid, bg));
    }
  }
  return worst;
}

// ---------- 要檢查的組合 ----------

/** 文字顏色：元件裡拿來當字色（color / fill）的變數。--accent-danger 只畫線，不當字（淺色在區塊底色上不到 4.5）。 */
export const TEXT_TOKENS = [
  "--text-primary",
  "--text-secondary",
  "--text-muted",
  "--text-accent",
  "--accent-primary",
  "--accent-secondary",
  "--accent-success",
  "--accent-warning",
  "--text-danger",
  "--text-warning",
  "--text-success",
  "--text-info",
  "--text-pink",
  "--text-violet",
];

const GLASS_ON_PAGE = ["--bg-primary", "--bg-glass"];

// 「選中的按鈕」和首頁光暈這幾種底色比較深（深色）／比較濃（淺色），只會放下面這幾種字：
// 選中的按鈕是強調色字；首頁光暈上是標題、副標與強調色的小星號。全部文字顏色都過太勉強（--text-muted 會變得和
// --text-secondary 一樣亮，失去層次），所以這幾種底色只檢查真的會出現的字色。以後在這裡放別的顏色，要先加進清單。
const ON_SELECTED = ["--accent-primary", "--text-accent", "--text-primary", "--text-secondary"];
const ON_HERO_GLOW = ["--text-primary", "--text-secondary", "--accent-primary", "--text-accent"];

/** 常見底色：由下往上疊的每一層。texts 沒寫就是每一種文字顏色都要過。 */
export const SURFACES = [
  { name: "頁面", layers: ["--bg-primary"] },
  { name: "區塊底（頁尾、輸入框、手機選單）", layers: ["--bg-secondary"] },
  { name: "卡片（在頁面上）", layers: GLASS_ON_PAGE },
  { name: "卡片（在區塊底上）", layers: ["--bg-secondary", "--bg-glass"] },
  { name: "實心卡片", layers: ["--bg-card"] },
  { name: "實心卡片（滑鼠移上去）", layers: ["--bg-card-hover"] },
  { name: "導覽列", layers: ["--bg-primary", "--bg-nav"] },
  { name: "圖表提示框", layers: [...GLASS_ON_PAGE, "--bg-tooltip"] },
  { name: "事件卡片內層", layers: [...GLASS_ON_PAGE, "--bg-inset"] },
  { name: "按鈕滑鼠移上去", layers: [...GLASS_ON_PAGE, "--bg-hover"] },
  { name: "選中的按鈕", layers: [...GLASS_ON_PAGE, "--accent-primary-dim"], texts: ON_SELECTED },
  { name: "選中的按鈕（在區塊底上）", layers: ["--bg-secondary", "--accent-primary-dim"], texts: ON_SELECTED },
  { name: "數字卡片（漸層淡底）", layers: [...GLASS_ON_PAGE, "--gradient-card"] },
  // 首頁背景的兩團光暈：opacity-20 / opacity-15 的圓再模糊，最濃的中心就是這個透明度
  { name: "首頁光暈（青綠）", layers: ["--bg-primary", { color: "--accent-primary", alpha: 0.2 }], texts: ON_HERO_GLOW },
  { name: "首頁光暈（藍）", layers: ["--bg-primary", { color: "#3B82F6", alpha: 0.15 }], texts: ON_HERO_GLOW },
];

// InfoBox 的淡底：顏色 × 3%（SimulatorInputs.tsx 的 InfoBox），疊在卡片上
const INFOBOX_TINTS = ["#ec4899", "#10b981", "#3b82f6", "#f59e0b", "#8b5cf6", "#94a3b8", "#ef4444", "#6366f1", "--accent-warning"];

/** 只出現在特定地方的組合 */
export const SPECIAL_PAIRS = [
  { where: "主要按鈕（亮綠漸層）上的字", fg: "--text-on-gradient", layers: ["--gradient-button"] },
  { where: "「開始試算」按鈕（實心強調色）上的字", fg: "--bg-primary", layers: ["--accent-primary"] },
  { where: "首頁大標題漸層字（頁面）", fg: "--gradient-hero", layers: ["--bg-primary"] },
  { where: "首頁大標題漸層字（青綠光暈）", fg: "--gradient-hero", layers: ["--bg-primary", { color: "--accent-primary", alpha: 0.2 }] },
  { where: "首頁大標題漸層字（藍光暈）", fg: "--gradient-hero", layers: ["--bg-primary", { color: "#3B82F6", alpha: 0.15 }] },
  { where: "首頁徽章（光暈上的強調色淡底）", fg: "--accent-primary", layers: ["--bg-primary", { color: "--accent-primary", alpha: 0.2 }, "--accent-primary-dim"] },
  { where: "錯誤提示（紅色淡底）", fg: "--text-danger", layers: [...GLASS_ON_PAGE, "rgba(239, 68, 68, 0.1)"] },
  { where: "「數字改過了」提醒（琥珀淡底）", fg: "--text-warning", layers: [...GLASS_ON_PAGE, "rgba(245, 158, 11, 0.1)"] },
  { where: "借錢投資的提醒（--bg-warning-soft）", fg: "--text-warning", layers: [...GLASS_ON_PAGE, { color: "#3b82f6", alpha: 0.03 }, "--bg-warning-soft"] },
  { where: "每月還款金額（--bg-info-soft）", fg: "--text-info", layers: [...GLASS_ON_PAGE, { color: "#3b82f6", alpha: 0.03 }, "--bg-info-soft"] },
  { where: "「確定刪除」按鈕（--bg-danger-soft）", fg: "--text-danger", layers: ["--bg-secondary", "--bg-danger-soft"] },
  { where: "「確定刪除」按鈕，滑鼠移上去（--bg-danger-soft-hover）", fg: "--text-danger", layers: ["--bg-secondary", "--bg-danger-soft-hover"] },
  { where: "刪除 ✕，滑鼠移上去（卡片上的 --bg-danger-soft）", fg: "--text-danger", layers: [...GLASS_ON_PAGE, "--bg-danger-soft"] },
  { where: "刪除劇本 ✕，滑鼠移上去（區塊底上的 --bg-danger-soft）", fg: "--text-danger", layers: ["--bg-secondary", "--bg-danger-soft"] },
  { where: "頁尾開發者聲明（紫色淡底）內文", fg: "--text-secondary", layers: ["--bg-secondary", "rgba(139, 92, 246, 0.05)"] },
  { where: "頁尾開發者聲明（紫色淡底）粗體", fg: "--text-primary", layers: ["--bg-secondary", "rgba(139, 92, 246, 0.05)"] },
  { where: "頁尾開發者聲明（紫色淡底）標題", fg: "--accent-secondary", layers: ["--bg-secondary", "rgba(139, 92, 246, 0.05)"] },
  { where: "頁尾免責聲明（琥珀淡底）內文", fg: "--text-secondary", layers: ["--bg-secondary", "rgba(245, 158, 11, 0.08)"] },
  { where: "頁尾免責聲明（琥珀淡底）標題", fg: "--accent-warning", layers: ["--bg-secondary", "rgba(245, 158, 11, 0.08)"] },
  // InfoBox：每一種淡底 × 每一種文字顏色（說明框裡會放各種顏色的字）
  ...INFOBOX_TINTS.flatMap((tint) =>
    TEXT_TOKENS.map((fg) => ({
      where: `說明框（${tint} 3% 淡底）`,
      fg,
      layers: [...GLASS_ON_PAGE, { color: tint, alpha: 0.03 }],
      group: "infobox",
    })),
  ),
];

/**
 * 資產成長曲線兩塊漸層面積最濃處的透明度，必須和 lib/chartTheme.ts 的 CHART_AREA_ALPHA 一樣（tests/contrast.test.ts 比對）。
 * 這支腳本只用 Node 內建模組、不載入 .ts，所以抄一份在這裡。
 */
export const CHART_AREA_ALPHA = { assets: 0.25, invested: 0.1 };
// 資產成長曲線的「帳面淨資產」面積：--accent-primary 由上往下淡到 0 的漸層。所有線都畫在面積上面（Chart.js 先畫填色），以最濃處計
const UNDER_ASSET_AREA = [...GLASS_ON_PAGE, { color: "--accent-primary", alpha: CHART_AREA_ALPHA.assets }];
// 「投入本金」面積（--text-secondary 漸層）也在底下：兩塊面積重疊的地方。曾經兩塊是 30% + 20%，深色主題的線在這裡只剩 2.5:1
const UNDER_BOTH_AREAS = [...GLASS_ON_PAGE, { color: "--text-secondary", alpha: CHART_AREA_ALPHA.invested }, { color: "--accent-primary", alpha: CHART_AREA_ALPHA.assets }];
// 扇形圖：外圈色帶、再疊內圈色帶（中位線一定落在內圈裡）
const FAN_OUTER = [...GLASS_ON_PAGE, "--chart-band-outer"];
const FAN_BOTH = [...FAN_OUTER, "--chart-band-inner"];

/**
 * 開關（ToggleTrack）打開時的軌道顏色。元件裡用到的 --toggle-on-* 都要列在這裡（tests/contrast.test.ts 會掃原始碼比對），
 * 每一種都量「白色圓鈕對軌道」與「軌道對卡片」。
 */
export const TOGGLE_ON_TOKENS = [
  "--toggle-on-amber",
  "--toggle-on-emerald",
  "--toggle-on-pink",
  "--toggle-on-blue",
  "--toggle-on-red",
  "--toggle-on-indigo",
];

// 「選一個」的按鈕（ChoiceButtons、市場假設 chip）實際放的底色：導覽列、手機選單、卡片
const CHOICE_SURFACES = [
  { name: "導覽列", layers: ["--bg-primary", "--bg-nav"] },
  { name: "手機選單", layers: ["--bg-secondary"] },
  { name: "卡片", layers: GLASS_ON_PAGE },
];

// 次要按鈕（.btn-secondary）實際放的底色：首頁（頁面、步驟區、結尾區 12% 光暈）、導覽列與手機選單、卡片裡（存檔、工具卡、錯誤頁）
const BUTTON_SURFACES = [
  { name: "頁面", layers: ["--bg-primary"] },
  { name: "區塊底（首頁步驟區、手機選單）", layers: ["--bg-secondary"] },
  { name: "導覽列", layers: ["--bg-primary", "--bg-nav"] },
  { name: "卡片（在頁面上）", layers: GLASS_ON_PAGE },
  { name: "卡片（在區塊底上）", layers: ["--bg-secondary", "--bg-glass"] },
  { name: "實心卡片", layers: ["--bg-card"] },
  { name: "首頁結尾區（12% 青綠光暈）", layers: ["--bg-primary", { color: "--accent-primary", alpha: 0.12 }] },
];

// 滑桿軌道實際放的底色：毛玻璃卡片、區塊底上的卡片、實心卡片、卡片裡的說明框（InfoBox 3% 淡底，最暗的一種）
const TRACK_SURFACES = [
  { name: "卡片（在頁面上）", layers: GLASS_ON_PAGE },
  { name: "卡片（在區塊底上）", layers: ["--bg-secondary", "--bg-glass"] },
  { name: "實心卡片", layers: ["--bg-card"] },
  ...INFOBOX_TINTS.map((tint) => ({ name: `說明框（${tint} 3% 淡底）`, layers: [...GLASS_ON_PAGE, { color: tint, alpha: 0.03 }] })),
];

/**
 * 圖表的線條、參考線與格線、開關、選中的框與焦點框、次要按鈕外框、滑桿軌道（圖形，≥ 3:1）：線條本身都不加透明度，底下疊的是它實際畫在上面的東西。
 * 圖表（Chart.js）每一個 kind 為 line 的顏色（lib/chartTheme.ts 的 CHART_COLORS）都要出現在這裡，tests/contrast.test.ts 會比對。
 */
export const GRAPHIC_PAIRS = [
  { where: "圖表線：帳面淨資產、租屋、要達成目標的步調（卡片上）", fg: "--accent-primary", layers: GLASS_ON_PAGE },
  { where: "圖表線：投資帳戶總市值、買房、目標線、扇形外圈邊線（卡片上）", fg: "--accent-secondary", layers: GLASS_ON_PAGE },
  { where: "圖表線：換算成今天的購買力（卡片上）", fg: "--chart-amber", layers: GLASS_ON_PAGE },
  { where: "圖表線：照目前步調、房貸繳清參考線（卡片上）", fg: "--text-muted", layers: GLASS_ON_PAGE },
  { where: "圖表線：投入本金（卡片上）", fg: "--text-secondary", layers: GLASS_ON_PAGE },
  { where: "圖表線：投資帳戶總市值（帳面淨資產漸層上）", fg: "--accent-secondary", layers: UNDER_ASSET_AREA },
  { where: "圖表線：換算成今天的購買力（帳面淨資產漸層上）", fg: "--chart-amber", layers: UNDER_ASSET_AREA },
  { where: "圖表線：投入本金（帳面淨資產漸層上）", fg: "--text-secondary", layers: UNDER_ASSET_AREA },
  { where: "圖表線：投資帳戶總市值（兩塊漸層重疊處）", fg: "--accent-secondary", layers: UNDER_BOTH_AREAS },
  { where: "圖表線：換算成今天的購買力（兩塊漸層重疊處）", fg: "--chart-amber", layers: UNDER_BOTH_AREAS },
  { where: "圖表線：投入本金（兩塊漸層重疊處）", fg: "--text-secondary", layers: UNDER_BOTH_AREAS },
  // 格線（Chart.js 的橫向虛線）：曾經用 --border-subtle，不到 1.3:1 也沒量過
  { where: "圖表格線（卡片上）", fg: "--chart-grid", layers: GLASS_ON_PAGE },
  { where: "圖表格線（區塊底上的卡片）", fg: "--chart-grid", layers: ["--bg-secondary", "--bg-glass"] },
  // 人生事件標記：圓點是實心卡片底色、外圈 2px 強調色；外圈對圓點的底要分得出來
  { where: "人生事件標記的外圈（圓點的實心底上）", fg: "--accent-primary", layers: ["--bg-card"] },
  { where: "圖表的鍵盤焦點框（卡片上）", fg: "--accent-primary", layers: GLASS_ON_PAGE },
  { where: "扇形圖外圈邊線（外圈色帶上）", fg: "--accent-secondary", layers: FAN_OUTER },
  // 扇形圖的中位線與內圈邊線都用 --chart-median：內圈邊線一側是外圈色帶、另一側是兩層色帶，兩邊都要過
  { where: "扇形圖中位線、內圈邊線（兩層色帶上）", fg: "--chart-median", layers: FAN_BOTH },
  { where: "扇形圖內圈邊線（外圈色帶上）", fg: "--chart-median", layers: FAN_OUTER },
  { where: "扇形圖中位線（卡片上，第 0 年附近色帶還很窄）", fg: "--chart-median", layers: GLASS_ON_PAGE },
  // 0 元參考線可能穿過任何一層色帶（P25 已經低於 0、P75 還高於 0 的年份）
  { where: "扇形圖 0 元參考線（卡片上）", fg: "--chart-zero", layers: GLASS_ON_PAGE },
  { where: "扇形圖 0 元參考線（外圈色帶上）", fg: "--chart-zero", layers: FAN_OUTER },
  { where: "扇形圖 0 元參考線（兩層色帶上）", fg: "--chart-zero", layers: FAN_BOTH },
  // 開關（ToggleTrack）：圓鈕的位置就是開或關，所以白色圓鈕對軌道要看得出來；軌道對卡片也要看得出來（開關在哪、開了沒）。
  // 開、關兩種狀態都量（以前只量關閉時的圓鈕，淺色主題打開的琥珀、翠綠開關整顆都不到 3:1 也沒抓到）。
  { where: "開關關閉時，白色圓鈕在軌道上", fg: "#FFFFFF", layers: ["--toggle-off"] },
  { where: "開關關閉時，軌道在卡片上", fg: "--toggle-off", layers: GLASS_ON_PAGE },
  ...TOGGLE_ON_TOKENS.flatMap((token) => [
    { where: `開關打開時，白色圓鈕在軌道上（${token}）`, fg: "#FFFFFF", layers: [token] },
    { where: `開關打開時，軌道在卡片上（${token}）`, fg: token, layers: GLASS_ON_PAGE },
  ]),
  // 「選一個」的按鈕：選中那顆的邊框（--accent-primary）要從底色裡跳出來，不能只靠淡底分辨
  ...CHOICE_SURFACES.map(({ name, layers }) => ({ where: `選中的按鈕邊框（${name}）`, fg: "--accent-primary", layers })),
  // 市場假設等 chip 的鍵盤焦點框（2px --accent-primary 外框）
  { where: "chip 按鈕的鍵盤焦點框（卡片上）", fg: "--accent-primary", layers: GLASS_ON_PAGE },
  // 次要按鈕（.btn-secondary）的外框：看得出那是一顆按鈕。底色是它實際出現的地方
  ...BUTTON_SURFACES.map(({ name, layers }) => ({ where: `次要按鈕外框（${name}）`, fg: "--border-button", layers })),
  // 滑桿軌道：看得出滑桿在哪裡、有多長。滑桿放在卡片裡，也會放在說明框（3% 淡底）裡
  ...TRACK_SURFACES.map(({ name, layers }) => ({ where: `滑桿軌道（${name}）`, fg: "--slider-track", layers })),
  // 試算頁分頁列：選中那一頁的邊框（分頁列的底是 --bg-secondary；邊框內側是選中的淡底）
  { where: "選中的分頁邊框（分頁列底色上）", fg: "--accent-primary", layers: ["--bg-secondary"] },
  { where: "選中的分頁邊框（選中的淡底上）", fg: "--accent-primary", layers: ["--bg-secondary", "--accent-primary-dim"] },
];

// ---------- 計算 ----------

/** 算出所有組合在兩套主題下的對比。每一列：{ kind, where, fg, dark, light, min, pass } */
export function computeContrast(cssText) {
  const themes = parseThemes(cssText);
  const rows = [];
  const add = (kind, where, fg, layers, threshold) => {
    const dark = worstRatio(themes.dark, fg, layers);
    const light = worstRatio(themes.light, fg, layers);
    rows.push({ kind, where, fg, dark, light, threshold, pass: dark >= threshold && light >= threshold });
  };
  for (const surface of SURFACES) {
    for (const fg of surface.texts ?? TEXT_TOKENS) add("text", surface.name, fg, surface.layers, TEXT_MIN);
  }
  for (const pair of SPECIAL_PAIRS) add(pair.group ?? "special", pair.where, pair.fg, pair.layers, TEXT_MIN);
  for (const pair of GRAPHIC_PAIRS) add("graphic", pair.where, pair.fg, pair.layers, GRAPHIC_MIN);
  const lightDiffs = [
    ...diffLightBlocks(themes.lightMedia, themes.lightAttr).map((d) => ({ ...d, copy: '[data-theme="light"]' })),
    ...diffLightBlocks(themes.lightMedia, themes.lightPrint).map((d) => ({ ...d, copy: "@media print" })),
  ];
  return { themes, rows, lightDiffs };
}

// ---------- 命令列 ----------

function fmt(n) {
  return n.toFixed(2).padStart(6);
}

function printReport({ rows, lightDiffs }) {
  const out = [];
  out.push(`顏色對比檢查（app/globals.css）：文字 ≥ ${TEXT_MIN}:1、圖表線條 ≥ ${GRAPHIC_MIN}:1。每格是「深色 / 淺色」。`);
  out.push("");
  out.push("1. 每一種文字顏色 × 每一種常見底色");
  for (const surface of SURFACES) {
    out.push(`  【${surface.name}】`);
    for (const r of rows.filter((x) => x.kind === "text" && x.where === surface.name)) {
      out.push(`    ${r.pass ? "OK " : "NG "} ${r.fg.padEnd(20)} ${fmt(r.dark)} / ${fmt(r.light)}`);
    }
  }
  out.push("");
  out.push("2. 特定位置");
  for (const r of rows.filter((x) => x.kind === "special")) {
    out.push(`    ${r.pass ? "OK " : "NG "} ${r.where}：${r.fg}  ${fmt(r.dark)} / ${fmt(r.light)}`);
  }
  out.push("");
  out.push("3. 說明框淡底（每一種淡底 × 每一種文字顏色，只列每種淡底最差的一組）");
  const infobox = rows.filter((x) => x.kind === "infobox");
  for (const where of [...new Set(infobox.map((x) => x.where))]) {
    const group = infobox.filter((x) => x.where === where);
    const worstDark = group.reduce((a, b) => (b.dark < a.dark ? b : a));
    const worstLight = group.reduce((a, b) => (b.light < a.light ? b : a));
    const pass = group.every((x) => x.pass);
    out.push(`    ${pass ? "OK " : "NG "} ${where}：深色最低 ${worstDark.dark.toFixed(2)}（${worstDark.fg}）、淺色最低 ${worstLight.light.toFixed(2)}（${worstLight.fg}）`);
  }
  out.push("");
  out.push("4. 圖形：圖表線條（在卡片上，或在它實際蓋過的色帶／漸層上）、開關、選中的框與焦點框、次要按鈕外框、滑桿軌道");
  for (const r of rows.filter((x) => x.kind === "graphic")) {
    out.push(`    ${r.pass ? "OK " : "NG "} ${r.where}：${r.fg}  ${fmt(r.dark)} / ${fmt(r.light)}`);
  }
  out.push("");
  const textRows = rows.filter((x) => x.kind !== "graphic");
  const minDark = textRows.reduce((a, b) => (b.dark < a.dark ? b : a));
  const minLight = textRows.reduce((a, b) => (b.light < a.light ? b : a));
  out.push(`文字最低：深色 ${minDark.dark.toFixed(2)}（${minDark.fg} 在「${minDark.where}」）、淺色 ${minLight.light.toFixed(2)}（${minLight.fg} 在「${minLight.where}」）`);
  out.push(`共 ${rows.length} 組（每組量深色、淺色各一次）。`);
  if (lightDiffs.length > 0) {
    out.push("");
    out.push("淺色的三段設定不一致（以 prefers-color-scheme 那段為準）：");
    for (const d of lightDiffs) out.push(`    ${d.copy} 的 ${d.name}: ${d.attr}（應該是 ${d.media}）`);
  }
  return out.join("\n");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH;
if (isMain) {
  const result = computeContrast(readFileSync(CSS_PATH, "utf8"));
  console.log(printReport(result));
  const failed = result.rows.filter((r) => !r.pass);
  if (failed.length > 0 || result.lightDiffs.length > 0) {
    console.error(`\n失敗：${failed.length} 組對比不足${result.lightDiffs.length > 0 ? "，淺色三段設定不一致" : ""}。`);
    process.exit(1);
  }
}
