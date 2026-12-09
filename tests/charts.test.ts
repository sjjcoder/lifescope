// 圖表元件（Chart.js）的結構檢查：直接讀原始碼與相依清單，鎖住換掉 Recharts 時定下的規則。執行：npm test
// .tsx 載入不了（node 的 type stripping 不處理 JSX），所以用讀文字的方式檢查；資料的行為在 tests/chartData.test.ts。
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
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
    assert.deepEqual(Object.keys(lock.packages).filter((p) => /(?:^|\/)recharts(?:-|$|\/)/.test(p)), []);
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

  test("Chart.js is only touched in ChartCanvas, with only the parts it uses registered", () => {
    for (const name of chartFiles.filter((n) => n !== "ChartCanvas.tsx")) {
      assert.doesNotMatch(read(`${CHART_DIR}/${name}`), /from "chart\.js/, `${name} 要透過 ChartCanvas`);
    }
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`).replace(/\/\/.*$/gm, "");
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
    assert.match(body, /new Chart(?:<[^>]+>)?\(canvas,/);
    assert.match(body, /return \(\) => \{[\s\S]*unsubscribe\(\);[\s\S]*chart\.destroy\(\);/);
    assert.match(body, /subscribeChartTheme\(/, "主題一換就重畫");
    // render 階段（元件函式本體、effect 以外）不能碰 window／document：伺服器端也會執行
    assert.doesNotMatch(source.replace(/useEffect\(\(\) => \{[\s\S]*?\n {2}\}, \[[^\]]*\]\);/g, ""), /\bwindow\.|\bdocument\./);
  });

  test("the canvas is an image with a plain-language label, reachable by keyboard", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    const canvas = source.slice(source.indexOf("<canvas"), source.indexOf("/>", source.indexOf("<canvas")));
    assert.match(canvas, /role="img"/);
    assert.match(canvas, /aria-label=\{`\$\{model\.summary\}/);
    assert.match(canvas, /tabIndex=\{0\}/);
    assert.match(canvas, /onKeyDown=\{onKeyDown\}/);
    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End", "Escape"]) assert.ok(source.includes(`case "${key}"`), key);
    assert.match(source, /aria-live="polite"/, "鍵盤換年份時唸出數字");
  });

  // 易讀標準：說明要「點一下打開」，不靠滑鼠移上去。Chart.js 的預設事件包含 click 與 touchstart；不可以把 events 改掉。
  test("the tooltip is the HTML one, fed by the table row, and is not limited to hover", () => {
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    assert.match(source, /tooltip: \{ enabled: false, external: onTooltip \}/);
    assert.match(source, /tooltipFromTable\(model\.table, tip\.index\)/);
    assert.doesNotMatch(source, /\bevents:\s*\[/, "不要改 Chart.js 的事件清單（預設包含點一下與觸控）");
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
  const fontSize = (selector: string) => {
    const m = css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]"=]/g, "\\$&")}\\s*\\{([^}]*)\\}`));
    assert.ok(m, `globals.css 找不到 ${selector}`);
    const size = m[1].match(/font-size:\s*([\d.]+)(px|rem)/);
    assert.ok(size, `${selector} 沒有寫字級`);
    return size[2] === "rem" ? Number(size[1]) * 16 : Number(size[1]);
  };

  test("tooltip, legend and hint are at least 15px; event labels at least 14px", () => {
    for (const selector of [".chart-tooltip", ".chart-legend", ".chart-hint"]) assert.ok(fontSize(selector) >= 15, selector);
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
