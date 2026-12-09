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
    const source = read(`${CHART_DIR}/ChartCanvas.tsx`);
    assert.match(source, /yAxisSuggestedRange\(datasets\.flatMap\(\(dataset\) => dataset\.data\), yRefs\)/);
    const y = source.slice(source.indexOf("      y: {"), source.indexOf("callback: (value) => formatAxisMoney", source.indexOf("      y: {")));
    assert.match(y, /beginAtZero: true/);
    assert.match(y, /suggestedMin: yRange\.suggestedMin/);
    assert.match(y, /suggestedMax: yRange\.suggestedMax/);
    assert.match(y, /maxTicksLimit: Y_TICK_LIMIT/);
    assert.match(y, /precision: 0/);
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
