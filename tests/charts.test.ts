// 圖表元件（Chart.js）的檢查。執行：npm test
// - lib/chartLifecycle.ts（建立、換資料、主題重畫、銷毀、設定）與 lib/chartDatasets.ts（每張圖的線）：用真的 Chart.js 加假的 canvas 跑。
// - components/charts/*.tsx 載入不了（node 的 type stripping 不處理 JSX），React 的部分（useEffect 的相依、JSX）用讀文字的方式檢查。
// 資料（model）的行為在 tests/chartData.test.ts。
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Chart } from "chart.js";

import { calculateProjection, type BasicParams } from "../lib/calculator.ts";
import { buildCompareModel, buildFanModel, buildProjectionModel, type ChartModelBase } from "../lib/chartData.ts";
import { compareDatasets, fanDatasets, projectionDatasets, type LineDataset } from "../lib/chartDatasets.ts";
import { applyChart, buildOptions, mountChart, type ChartContent, type ChartHooks, type LineChart, type MarkerLayout } from "../lib/chartLifecycle.ts";
import { resolveChartColors } from "../lib/chartTheme.ts";
import { DEFAULT_BASIC_PARAMS } from "../lib/defaults.ts";
import { fakeCanvas } from "./fakeCanvas.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Windows 上 git 可能把換行換成 CRLF（core.autocrlf），一律換回 LF，下面用 "\n" 找原始碼的檢查才不會失敗
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
// 拿掉單行註解與區塊註解（含 JSX 裡的註解），檢查原始碼時不會被註解裡的字騙過
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const CHART_DIR = "components/charts";
const chartFiles = readdirSync(join(ROOT, CHART_DIR)).filter((name) => name.endsWith(".tsx"));

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSources(full));
    else if (/\.(?:ts|tsx|mjs|js)$/.test(name)) out.push(full);
  }
  return out;
}

describe("dependencies", () => {
  // Recharts 不符合本專案的開源選用條件；scripts/check-licenses.mjs 的 EXCLUDED_PACKAGES 也會擋
  test("recharts is gone from package.json, the lockfile and the source", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.ok(!("recharts" in (pkg.dependencies ?? {})));
    assert.ok(!("recharts" in (pkg.devDependencies ?? {})));
    const lock = JSON.parse(read("package-lock.json"));
    // @recharts/ 底下的套件也算（同一批維護者，見 scripts/check-licenses.mjs 的 EXCLUDED_PACKAGES）
    assert.deepEqual(Object.keys(lock.packages).filter((p) => /(?:^|\/)@?recharts(?:-|$|\/)/.test(p)), []);
    const hits = ["app", "components", "lib"]
      .flatMap((dir) => listSources(join(ROOT, dir)))
      .filter((file) => /from\s+["']recharts|require\(["']recharts/.test(readFileSync(file, "utf8")))
      .map((file) => relative(ROOT, file));
    assert.deepEqual(hits, []);
  });

  test("chart.js is pinned to an exact version that matches the lockfile, with no wrapper package", () => {
    const pkg = JSON.parse(read("package.json"));
    const version: string = pkg.dependencies["chart.js"];
    assert.match(version, /^\d+\.\d+\.\d+$/, "版本要釘死（不用 ^ 或 ~）");
    assert.equal(JSON.parse(read("package-lock.json")).packages["node_modules/chart.js"].version, version);
    assert.ok(!("react-chartjs-2" in pkg.dependencies), "直接用 Chart.js，不加包裝套件");
  });
});

describe("chart components", () => {
  test("every chart component is a client component", () => {
    for (const name of chartFiles) {
      assert.match(read(`${CHART_DIR}/${name}`), /^"use client";/, name);
    }
  });

  test("Chart.js is only touched in lib/chartLifecycle.ts, with only the parts it uses registered", () => {
    for (const name of chartFiles) {
      assert.doesNotMatch(read(`${CHART_DIR}/${name}`), /from "chart\.js/, `${name} 要透過 lib/chartLifecycle.ts`);
    }
    // lib/chartDatasets.ts 只拿型別（import type 打包時會被拿掉）
    for (const line of read("lib/chartDatasets.ts").split("\n").filter((l) => /from "chart\.js/.test(l))) {
      assert.match(line, /^import type /, line);
    }
    const source = read("lib/chartLifecycle.ts").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(source, /chart\.js\/auto|registerables/, "不要把所有圖表類型都打包進來");
    const register = source.match(/Chart\.register\(([^)]*)\)/);
    assert.ok(register, "要明確註冊用到的元件");
    assert.deepEqual(
      register[1].split(",").map((s) => s.trim()).sort(),
      ["CategoryScale", "Filler", "LineController", "LineElement", "LinearScale", "PointElement", "Tooltip"],
    );
  });

  test("the chart is created inside useEffect and destroyed in its cleanup", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    const effect = source.indexOf("useEffect(() => {\n    const canvas = canvasRef.current;");
    assert.ok(effect >= 0, "建立圖表的 useEffect");
    const body = source.slice(effect, source.indexOf("}, [hooks]);", effect));
    // 建立、主題重畫、銷毀都在 lib/chartLifecycle.ts 的 mountChart（下面的「chart lifecycle」用真的 Chart.js 驗證）
    assert.match(body, /mountChart\(canvas, hooks, \(\) => latestRef\.current\)/);
    assert.match(body, /return \(\) => \{[\s\S]*dispose\(\);/);
    assert.match(read("lib/chartLifecycle.ts"), /subscribe: \(onChange: \(\) => void\) => \(\) => void = subscribeChartTheme/, "主題一換就重畫");
    // render 階段（元件函式本體、effect 以外）不能碰 window／document：伺服器端也會執行
    assert.doesNotMatch(source.replace(/useEffect\(\(\) => \{[\s\S]*?\n {2}\}, \[[^\]]*\]\);/g, ""), /\bwindow\.|\bdocument\./);
  });

  // 曾經的問題：canvas 本身是 role="img"、tabIndex=0。img 不是可以操作的角色，NVDA／JAWS 移到上面時停在瀏覽模式，
  // ← → 被閱讀器拿去移動虛擬游標，onKeyDown 不會執行，aria-live 的年份播報永遠不會出現；操作說明也沒有連到 canvas。
  test("choosing a year is a slider (screen readers switch to focus mode), described by the summary and the hint", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    const start = source.indexOf('className="chart-slider"');
    assert.ok(start >= 0, "canvas 外面要有選年份的框");
    const slider = source.slice(start, source.indexOf(">", source.indexOf("onBlur", start)));
    assert.match(slider, /role="slider"/);
    assert.match(slider, /tabIndex=\{0\}/);
    assert.match(slider, /aria-label=\{`\$\{model\.name\}：選年份看數字`\}/);
    for (const attr of ["aria-valuemin", "aria-valuemax", "aria-valuenow"]) assert.ok(slider.includes(`${attr}={`), attr);
    assert.match(slider, /aria-valuetext=\{content \? tooltipText\(content\) : "還沒選年份"\}/, "唸出那一年的數字（和提示框同一份）");
    assert.match(slider, /aria-describedby=\{`\$\{summaryId\} \$\{hintId\}`\}/);
    assert.match(slider, /onKeyDown=\{onKeyDown\}/);
    // 白話摘要與操作說明真的有那兩個 id
    assert.match(source, /<p id=\{summaryId\} hidden>\s*\{`\$\{model\.summary\}。每一年的數字，可以按上面的「用表格看」。`\}/);
    assert.match(source, /<p id=\{hintId\} className="chart-hint/);
    // canvas 在 slider 裡面（slider 的子元素對閱讀器來說只是外觀），本身不能再是可聚焦的 img
    const canvas = source.slice(source.indexOf("<canvas"), source.indexOf("/>", source.indexOf("<canvas")));
    assert.ok(source.indexOf("<canvas") > start, "canvas 要包在選年份的框裡（Chart.js 依它的上一層決定大小）");
    assert.doesNotMatch(canvas, /tabIndex|role="img"/);
    assert.match(canvas, /aria-hidden="true"/);
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Home", "End", "Escape"]) assert.ok(source.includes(`case "${key}"`), key);
    assert.doesNotMatch(source, /aria-live=/, "slider 的數值由閱讀器直接唸，不再另外播報（避免唸兩次）");
  });

  // WCAG 1.4.13：滑鼠叫出的提示框會蓋住圖的上方（目標線標籤、事件名稱），要能不移動滑鼠就關掉。
  // 曾經的問題：Esc 只寫在 canvas 的 onKeyDown 裡，只有 canvas 有焦點時才收得到。
  test("Esc closes the tooltip wherever the focus is, while the tooltip is open", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    const start = source.indexOf("if (!tipOpen) return;");
    assert.ok(start >= 0, "提示框開著時才掛監聽");
    const body = source.slice(start, source.indexOf("}, [tipOpen]);", start));
    assert.match(body, /document\.addEventListener\("keydown", (\w+)\)/);
    assert.match(body, /return \(\) => document\.removeEventListener\("keydown", \w+\)/);
    assert.match(body, /event\.key !== "Escape"/);
    assert.match(body, /activateIndex\(chart, null\)/);
    assert.match(body, /setTip\(null\)/);
  });

  test("event markers go through layoutMarkerButtons and show their year's numbers on hover", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    assert.match(source, /layoutMarkerButtons\(points, layout\.width\)/);
    const start = source.indexOf("markerButtons.map(");
    assert.ok(start >= 0);
    const block = source.slice(start, source.indexOf("</button>", start));
    assert.match(block, /aria-label=\{button\.ariaLabel\}/);
    assert.match(block, /onClick=\{\(\) => onMarkerClick\?\.\(first\)\}/);
    // 滑到標記上時不能讓提示框消失：canvas 收到 mouseout 後，Chart.js 在下一個畫面清掉提示框，
    // 所以轉一個 mousemove 給 canvas（排在 mouseout 後面處理），不能直接叫出提示框
    assert.match(block, /onMouseEnter=\{\(event\) => forwardHover\(event\.currentTarget\)\}/, "滑到標記上時不能讓提示框消失");
    const forward = source.slice(source.indexOf("const forwardHover"), source.indexOf("const hideTip"));
    assert.match(forward, /canvasRef\.current\?\.dispatchEvent\(\s*new MouseEvent\("mousemove"/);
    assert.match(block, /\{button\.label && \(/, "名稱放不下時不畫");
  });

  // 曾經的問題：資料全是 0 時，Y 軸刻度變成「0、0、0、1 元、1 元、1 元」
  test("the Y axis uses yAxisSuggestedRange and whole-元 ticks", () => {
    const model = buildCompareModel([{ year: 0, rentNetWorth: 0, buyNetWorth: 0, rentCumCost: 0, buyCumCost: 0 }])!;
    const colors = resolveChartColors(null);
    const options = buildOptions(model, compareDatasets(model, colors), colors, "sans-serif", () => {});
    const y = options.scales?.y as Record<string, unknown> & { ticks: Record<string, unknown> };
    assert.equal(y.beginAtZero, true);
    assert.equal(y.suggestedMax, 10_000, "資料全是 0 時至少畫到 1 萬（yAxisSuggestedRange）");
    assert.equal(y.ticks.maxTicksLimit, 7);
    assert.equal(y.ticks.precision, 0);
    assert.equal((y.ticks.callback as (v: number) => string)(-2_000_000), "負 200 萬", "刻度用 formatAxisMoney");
  });

  // 易讀標準：說明要「點一下打開」，不靠滑鼠移上去。Chart.js 的預設事件包含 click 與 touchstart；不可以把 events 改掉。
  test("the tooltip is the HTML one, fed by the table row, and is not limited to hover", () => {
    const onTooltip = () => {};
    const model = buildCompareModel([{ year: 0, rentNetWorth: 1, buyNetWorth: 2, rentCumCost: 0, buyCumCost: 0 }])!;
    const colors = resolveChartColors(null);
    const options = buildOptions(model, compareDatasets(model, colors), colors, "sans-serif", onTooltip);
    assert.equal(options.plugins?.tooltip?.enabled, false);
    assert.equal(options.plugins?.tooltip?.external, onTooltip);
    assert.equal(options.events, undefined, "不要改 Chart.js 的事件清單（預設包含點一下與觸控）");
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    assert.match(source, /tooltipFromTable\(model\.table, tip\.index\)/);
    for (const file of [`${CHART_DIR}/ChartCanvas.tsx`, "lib/chartLifecycle.ts"]) {
      assert.doesNotMatch(read(file), /\bevents:\s*\[/, `${file}：不要改 Chart.js 的事件清單`);
    }
  });

  // 曾經的問題：資料 effect 的相依只要少列一個（例如寫成 [hooks]），那個值改變時圖就不會重畫——換了數字、圖還是舊的。
  // 主要的防線是 ESLint 的 react-hooks/exhaustive-deps（eslint.config.mjs 設成 error，看的是語法樹、涵蓋每一個 hook）。
  // 這裡是 npm test 也擋得住的第二道：React 的 effect 在 node 裡跑不起來，所以讀原始碼（先拿掉註解），
  // 確認資料 effect 一定會呼叫 applyChart、而且 effect 讀到的每一個元件裡的值都列在相依裡。
  // 元件裡的值（props、useMemo、useState）從元件本身讀出來，不手寫清單：之後加了新的 prop 也會被檢查到。
  // effect 做的事（換 chart.data、呼叫 update）由下面的「chart lifecycle」用真的 Chart.js 驗證。
  test("the data effect re-runs whenever anything it draws changes", () => {
    const source = stripComments(read(`${CHART_DIR}/ChartCanvas.tsx`));
    const marker = source.indexOf("latestRef.current = { model, datasets, markers: markerList };");
    assert.ok(marker >= 0, "資料 effect");
    const start = source.lastIndexOf("useEffect(() => {", marker);
    const close = source.indexOf("}, [", marker);
    const body = source.slice(start + "useEffect(() => {".length, close);
    // 一定呼叫：不能提早 return，也不能換成別的條件（例如 if (!chartRef.current)）
    assert.doesNotMatch(body, /\breturn\b/, "資料 effect 裡不能提早 return");
    assert.match(body, /^\s*latestRef\.current = \{ model, datasets, markers: markerList \};\s*if \(chartRef\.current\) applyChart\(chartRef\.current, latestRef\.current, hooks\);\s*$/);
    const deps = source
      .slice(close + "}, [".length, source.indexOf("]);", close))
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean)
      .sort();
    // 元件裡會變的值：props（函式參數的解構）、useMemo、useState 的值（ref 的 .current 不算）
    const signature = source.slice(source.indexOf("export default function ChartCanvas"), source.indexOf("}: {", source.indexOf("export default function ChartCanvas")));
    const props = [...signature.slice(signature.indexOf("({") + 2).matchAll(/(\w+)\s*,?/g)].map((m) => m[1]);
    const memos = [...source.matchAll(/const (\w+) = useMemo/g)].map((m) => m[1]);
    const states = [...source.matchAll(/const \[(\w+), set\w+\] = useState/g)].map((m) => m[1]);
    const candidates = [...props, ...memos, ...states];
    for (const name of ["model", "datasets", "legend", "markers", "markerList", "hooks", "tip", "layout"]) assert.ok(candidates.includes(name), `讀不到元件裡的 ${name}`);
    const used = candidates.filter((name) => new RegExp(`(?<![.\\w])${name}\\b(?!\\s*:)`).test(body)).sort();
    assert.deepEqual(deps, used, "相依要剛好是 effect 讀到的值");
    assert.deepEqual(used, ["datasets", "hooks", "markerList", "model"]);
  });

  test("eslint treats a missing hook dependency as an error, not a warning", () => {
    const config = read("eslint.config.mjs");
    assert.match(config, /"react-hooks\/exhaustive-deps":\s*"error"/);
  });

  test("each chart builds one model and hands the same model's table to ChartOrTable", () => {
    for (const [file, builder] of [
      ["ProjectionChart.tsx", "buildProjectionModel"],
      ["FanChart.tsx", "buildFanModel"],
      ["CompareChart.tsx", "buildCompareModel"],
      ["GoalComparisonChart.tsx", "buildGoalModel"],
    ]) {
      const source = read(`${CHART_DIR}/${file}`);
      assert.match(source, new RegExp(`const model = useMemo\\(\\(\\) => ${builder}\\(`), file);
      assert.match(source, /<ChartOrTable table=\{model\.table\}>/, file);
      assert.match(source, /<ChartCanvas\s+model=\{model\}/, file);
      assert.doesNotMatch(source, /e\.year === |\.portfolioValue \|\||formatTWD\(/, `${file} 不要自己另算數字`);
    }
  });
});

describe("chart text sizes in globals.css", () => {
  const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const toPx = (value: string, unit: string) => (unit === "rem" ? Number(value) * 16 : Number(value));
  // 內文字級 --fs-body：第一個定義是最小的（手機 17px），大螢幕的 media query 才放大到 18px
  const bodySize = () => {
    const m = css.match(/--fs-body:\s*([\d.]+)(px|rem)/);
    assert.ok(m, "globals.css 找不到 --fs-body");
    return toPx(m[1], m[2]);
  };
  const fontSize = (selector: string) => {
    const m = css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]"=]/g, "\\$&")}\\s*\\{([^}]*)\\}`));
    assert.ok(m, `globals.css 找不到 ${selector}`);
    if (/font-size:\s*var\(--fs-body\)/.test(m[1])) return bodySize();
    const size = m[1].match(/font-size:\s*([\d.]+)(px|rem)/);
    assert.ok(size, `${selector} 沒有寫字級`);
    return toPx(size[1], size[2]);
  };

  // 曾經的問題：提示框寫成 15px（說明、註腳的字級）。提示框裡是每一年的金額，是圖的主要內容，要和內文一樣大。
  test("the tooltip is body text (at least 17px on phones); its title is not smaller", () => {
    assert.equal(bodySize(), 17);
    assert.ok(fontSize(".chart-tooltip") >= 17, ".chart-tooltip");
    assert.ok(fontSize(".chart-tooltip-title") >= fontSize(".chart-tooltip"), ".chart-tooltip-title");
  });

  test("legend and hint are at least 15px; event labels at least 14px", () => {
    for (const selector of [".chart-legend", ".chart-hint"]) assert.ok(fontSize(selector) >= 15, selector);
    assert.ok(fontSize(".chart-marker-label") >= 14);
  });

  test("event markers are 44px buttons", () => {
    const block = css.match(/\.chart-marker\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.match(block, /width:\s*44px/);
    assert.match(block, /height:\s*44px/);
  });

  test("the old Recharts rules are gone", () => {
    assert.doesNotMatch(css, /recharts/);
  });
});

// ---------------------------------------------------------------------------
// 生命週期（lib/chartLifecycle.ts）：用真的 Chart.js、假的 canvas 跑

function basicProjection(overrides: Partial<BasicParams> = {}) {
  return calculateProjection({ ...DEFAULT_BASIC_PARAMS, customEvents: [], ...overrides } as BasicParams);
}

function countUpdates(chart: LineChart): () => number {
  let calls = 0;
  const original = chart.update.bind(chart);
  chart.update = ((mode?: Parameters<LineChart["update"]>[0]) => {
    calls += 1;
    return original(mode);
  }) as LineChart["update"];
  return () => calls;
}

function compareModel(years: number) {
  return buildCompareModel(
    Array.from({ length: years + 1 }, (_, year) => ({ year, rentNetWorth: 1_000_000 * (year + 1), buyNetWorth: 2_000_000 + 500_000 * year, rentCumCost: 0, buyCumCost: 0 })),
  )!;
}

describe("chart lifecycle (lib/chartLifecycle.ts, real Chart.js on a fake canvas)", () => {
  const noTheme = () => () => {};

  // 曾經的問題：這段寫在 ChartCanvas.tsx 裡測不到；資料 effect 的相依少了 model，換了數字圖也不會重畫，測試照樣全過。
  test("a new model replaces chart.data and calls update on the same Chart object", () => {
    const layouts: MarkerLayout[] = [];
    const hooks: ChartHooks = { onTooltip: () => {}, onMarkers: (layout) => layouts.push(layout) };
    let latest: ChartContent<ChartModelBase> | null = null;
    const { chart, dispose } = mountChart(fakeCanvas(600, 340), hooks, () => latest, noTheme);
    try {
      assert.deepEqual(chart.data.labels, [], "還沒有資料時什麼都不畫");
      const updates = countUpdates(chart);

      const first = compareModel(10);
      latest = { model: first, datasets: compareDatasets as ChartContent<ChartModelBase>["datasets"], markers: [] };
      applyChart(chart, latest, hooks);
      assert.equal(chart.data.labels, first.years);
      assert.deepEqual(chart.data.datasets.map((d) => d.data), [first.rent, first.buy]);
      assert.equal(updates(), 1);
      assert.equal(chart.scales.x.max, 10, "X 軸到第 10 年");

      const second = compareModel(30);
      latest = { ...latest, model: second };
      applyChart(chart, latest, hooks);
      assert.equal(chart.data.labels, second.years, "換成新的 model");
      assert.equal(chart.data.datasets[0].data, second.rent);
      assert.equal(updates(), 2, "換資料後有重畫");
      assert.equal(chart.scales.x.max, 30, "版面也跟著新的資料");
      assert.equal(chart.scales.y.max >= 31_000_000, true, "Y 軸涵蓋新的最大值");

      // 事件標記：版面算好以後（afterUpdate）把位置交給 React
      const events = [{ year: 5, name: "買車", amount: -800_000 }];
      const projection = buildProjectionModel(basicProjection({ isEventsEnabled: true, customEvents: events }), events)!;
      latest = { model: projection, datasets: projectionDatasets as ChartContent<ChartModelBase>["datasets"], markers: projection.markers };
      applyChart(chart, latest, hooks);
      const last = layouts[layouts.length - 1];
      assert.deepEqual(last.positions.map((p) => p.year), [5]);
      assert.equal(last.width, 600);
    } finally {
      dispose();
    }
  });

  test("mountChart draws what is already there, redraws on a theme change, and cleans up", () => {
    let onThemeChange: (() => void) | null = null;
    let unsubscribed = 0;
    const subscribe = (listener: () => void) => {
      onThemeChange = listener;
      return () => {
        unsubscribed += 1;
      };
    };
    const model = compareModel(5);
    const content: ChartContent<ChartModelBase> = { model, datasets: compareDatasets as ChartContent<ChartModelBase>["datasets"], markers: [] };
    const canvas = fakeCanvas(600, 340);
    const { chart, dispose } = mountChart(canvas, { onTooltip: () => {}, onMarkers: () => {} }, () => content, subscribe);
    assert.equal(chart.data.labels, model.years, "建立時已經有資料就先畫");
    // 用 assert.ok 比對同一個物件：失敗時 assert.equal 會想把整個 Chart 物件印出來比較，跑很久還會用光記憶體
    assert.ok(Chart.getChart(canvas) === chart, "建立的就是這張圖");
    const updates = countUpdates(chart);
    assert.ok(onThemeChange, "有訂閱主題改變");
    (onThemeChange as () => void)();
    assert.equal(updates(), 1, "主題一換就重畫");
    dispose();
    assert.equal(unsubscribed, 1, "銷毀時取消訂閱");
    assert.ok(Chart.getChart(canvas) === undefined, "圖表已經銷毀");
  });
});

// ---------------------------------------------------------------------------
// 每張圖的線（lib/chartDatasets.ts）

describe("chart datasets (lib/chartDatasets.ts)", () => {
  const colors = resolveChartColors(null);

  // 曾經的問題：fill: { target: 2 } 只寫在 FanChart.tsx，沒有測試；改成 3 時內圈色帶填到「運氣好」那條線，範圍就錯了。
  test("the fan chart bands fill between the right lines", () => {
    const model = buildFanModel([
      { year: 0, p10: 1, p25: 2, p50: 3, p75: 4, p90: 5 },
      { year: 1, p10: 1, p25: 3, p50: 5, p75: 7, p90: 9 },
    ])!;
    const sets = fanDatasets(model, colors);
    const at = (data: LineDataset["data"]) => {
      const index = sets.findIndex((set) => set.data === data);
      assert.ok(index >= 0);
      return index;
    };
    const target = (data: LineDataset["data"]) => (sets[at(data)].fill as { target: number }).target;
    assert.equal(target(model.p75), at(model.p25), "內圈（比較常見的範圍）：比一般好一些 → 比一般差一些");
    assert.equal(target(model.p90), at(model.p10), "外圈（中間八成）：運氣好 → 運氣差");
    assert.equal(sets[at(model.p75)].backgroundColor, colors.bandInner);
    assert.equal(sets[at(model.p90)].backgroundColor, colors.bandOuter);
    for (const data of [model.p50, model.p25, model.p10]) assert.equal(sets[at(data)].fill, false, "只有色帶的上緣填色");
    // 線畫在色帶上面：陣列前面的畫在上面，中位線在最前面
    assert.equal(at(model.p50), 0);
  });

  test("the projection chart draws the purchasing-power line dashed only when there is a loan", () => {
    const plain = buildProjectionModel(basicProjection())!;
    const loan = buildProjectionModel(basicProjection({ leverageAmount: 1_000_000, leverageRate: 3, leverageYears: 7 }))!;
    const dash = (model: typeof plain) => projectionDatasets(model, colors).find((set) => set.data === model.realAssets)?.borderDash;
    assert.equal(plain.hasLoan, false);
    assert.deepEqual(dash(plain), []);
    assert.equal(loan.hasLoan, true);
    assert.deepEqual(dash(loan), [5, 5]);
    assert.equal(projectionDatasets(loan, colors).length, 4, "有貸款時多一條「投資帳戶總市值」");
  });
});

// ---------------------------------------------------------------------------
// 手機上的提示框（app/globals.css 的 .chart-tooltip、ChartCanvas.tsx）

describe("the tooltip on phones", () => {
  const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const escape = (selector: string) => selector.replace(/[.[\]"=()]/g, "\\$&");
  /** 某個選擇器的第一條規則內容；scope 是一段 @media 的內容時，規則前面可能是 { */
  const rule = (selector: string, scope = css) => scope.match(new RegExp(`(?:^|[{}])\\s*${escape(selector)}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  /** @media 那一段（含大括號裡的所有規則） */
  const mediaBlock = (query: RegExp) => {
    const start = css.search(query);
    assert.ok(start >= 0, `globals.css 找不到 ${query}`);
    const open = css.indexOf("{", start);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
    }
    return "";
  };

  // 曾經的問題：dd 設了 overflow-wrap: anywhere，手機上「1 億 2,346 萬」被拆成「1 億 2,346」和「萬」兩行
  test("amounts stay on one line; only column names and event names wrap", () => {
    const dd = rule(".chart-tooltip dd");
    assert.match(dd, /white-space:\s*nowrap/);
    assert.doesNotMatch(dd, /overflow-wrap:\s*anywhere/);
    assert.match(rule(".chart-tooltip dt"), /overflow-wrap:\s*anywhere/, "欄名可以換行");
    assert.match(rule(".chart-tooltip dl > div"), /flex-wrap:\s*wrap/, "放不下時金額整個換到下一行");
    assert.match(rule(".chart-tooltip dd[data-wrap]"), /white-space:\s*normal/, "事件名稱可以換行");
    // 哪一欄是文字由 model 決定：只有「這一年的事件」
    const events = [{ year: 3, name: "結婚、買房、生小孩", amount: -12_345_678 }];
    const withEvents = buildProjectionModel(basicProjection({ isEventsEnabled: true, customEvents: events }), events)!;
    assert.deepEqual(withEvents.table.wrapColumns, [withEvents.table.columns.length - 1]);
    assert.match(withEvents.table.columns[withEvents.table.wrapColumns![0]], /事件/);
    assert.equal(buildProjectionModel(basicProjection())!.table.wrapColumns, undefined);
    assert.match(read(`${CHART_DIR}/ChartCanvas.tsx`), /<dd data-wrap=\{wrapColumns\.has\(i\) \? "true" : undefined\}>/);
  });

  // 曾經的問題：手機上提示框疊在圖上，圖框約 300px 寬，提示框幾乎蓋住整張圖
  test("on narrow screens the tooltip sits below the chart, in the page flow, at the same text size", () => {
    const block = mediaBlock(/@media \(width < 40rem\)\s*\{[^}]*\.chart-tooltip\s*\{/);
    const tip = rule(".chart-tooltip", block);
    assert.match(tip, /position:\s*static/);
    assert.match(tip, /transform:\s*none/);
    assert.match(tip, /max-width:\s*none/);
    assert.doesNotMatch(block, /font-size/, "字級不縮小");
    // 大螢幕照舊疊在圖上，位置來自 ChartCanvas 給的 CSS 變數
    const wide = rule(".chart-tooltip");
    assert.match(wide, /position:\s*absolute/);
    assert.match(wide, /left:\s*var\(--tip-left/);
    assert.match(wide, /transform:\s*translateX\(var\(--tip-shift/);
    assert.match(rule(".chart-figure"), /position:\s*relative/);
  });

  test("the tooltip is rendered after the chart frame, not inside it", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    const frame = source.indexOf("<div className={`chart-frame ${heightClass}`}>");
    const tooltip = source.indexOf('className="chart-tooltip no-print"');
    assert.ok(frame >= 0 && tooltip > frame);
    const between = source.slice(frame, tooltip);
    const opened = between.match(/<div\b/g)?.length ?? 0;
    const closed = between.match(/<\/div>/g)?.length ?? 0;
    assert.equal(opened - closed, 1, "提示框前面圖框已經結束（只剩提示框自己的 <div 還沒關）");
    assert.match(source, /<div className="chart-figure">/);
  });

  test("tooltip text is body text: line height at least 1.6", () => {
    const lineHeight = rule(".chart-tooltip").match(/line-height:\s*([\d.]+)/);
    assert.ok(lineHeight && Number(lineHeight[1]) >= 1.6, "易讀標準：內文行高 ≥ 1.6");
  });
});
