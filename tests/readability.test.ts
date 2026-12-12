// 易讀標準（Scope 易讀標準 v1）的回歸檢查：直接讀頁面原始碼，鎖住審查修過的地方。執行：npm test
// 頁面是 .tsx，node 的 type stripping 載入不了，所以用讀文字的方式檢查。
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as labels from "../lib/labels.ts";
import { BASIC_FIELD_RANGES, GOAL_FIELD_RANGES, HOUSING_FIELD_RANGES, MC_FIELD_RANGES, type FieldRange } from "../lib/defaults.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Windows 上 git 可能把換行換成 CRLF（core.autocrlf），一律換回 LF，下面用 "\n" 找原始碼的檢查才不會失敗
const read = (path: string) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");

/** 易讀標準 §3 的句長：標點也算一個字，空白不算；emoji 算一個字。 */
function sentenceLength(sentence: string): number {
  return [...sentence.replace(/\s/g, "")].length;
}

/** 把首頁 STEPS 的模板字串換成畫面上真正的字（${TAB_LABELS.basic} → 複利試算） */
function fillLabels(template: string): string {
  return template.replace(/\$\{([A-Z_]+)(?:\.(\w+))?\}/g, (whole, name: string, key?: string) => {
    const value = (labels as Record<string, unknown>)[name];
    const text = key === undefined ? value : (value as Record<string, unknown> | undefined)?.[key];
    if (typeof text !== "string") throw new Error(`lib/labels.ts 找不到 ${whole}`);
    return text;
  });
}

function homeStepDescriptions(): string[] {
  const source = read("app/page.tsx");
  const list = [...source.matchAll(/desc: `([^`]*)`/g)].map((m) => fillLabels(m[1]));
  assert.equal(list.length, 3, "首頁應該剛好有三步驟");
  return list;
}

describe("home page three steps", () => {
  // 曾經的問題：第 2 步叫人拉「月收入」，但月收入不參與任何計算，照做的人第一個拉它卻什麼都沒變。
  test("step 2 only names fields that change the result", () => {
    const step2 = homeStepDescriptions()[1];
    assert.ok(!step2.includes("月收入"), step2);
    assert.ok(step2.includes("月投資額"), step2);
    assert.ok(step2.includes(labels.FIRE_CARD_LABEL), "月支出的效果要寫出它改變的那張卡片");
  });

  test("every sentence is at most 40 characters", () => {
    for (const desc of homeStepDescriptions()) {
      for (const sentence of desc.split("。").filter((s) => s.trim() !== "")) {
        assert.ok(sentenceLength(sentence + "。") <= 40, `${sentenceLength(sentence + "。")} 字：${sentence}`);
      }
    }
  });

  test("the FIRE card on the simulator uses the shared label", () => {
    assert.ok(read("app/simulator/page.tsx").includes("{FIRE_CARD_LABEL}"));
  });

  test("the income slider says it does not change the result and is not the first slider", () => {
    const source = read("components/simulator/BasicTab.tsx");
    const income = source.indexOf('id="monthlyIncome"');
    const investment = source.indexOf('id="monthlyInvestment"');
    assert.ok(income > 0 && investment > 0);
    assert.ok(investment < income, "月投資額要排在月收入前面");
    const incomeBlock = source.slice(income, source.indexOf("/>", income));
    assert.match(incomeBlock, /hint="[^"]*不會改變試算結果/);
  });
});

// 易讀標準 §2：每頁只有一個最主要的按鈕，顏色最明顯。
describe("one primary button per page", () => {
  test("the simulator hides the navbar start button, which only links back to itself", () => {
    assert.match(read("app/simulator/page.tsx"), /<Navbar hideStartButton\s*\/>/);
  });

  test("no .btn-accent on the simulator page or its components", () => {
    const files = [
      "app/simulator/page.tsx",
      ...readdirSync(join(ROOT, "components/simulator"))
        .filter((name) => name.endsWith(".tsx"))
        .map((name) => `components/simulator/${name}`),
    ];
    for (const file of files) assert.ok(!read(file).includes("btn-accent"), file);
  });

  // 曾經的問題：首頁有四顆一樣醒目的「開始試算」（導覽列、大標題下、三步驟下、頁尾上方那顆還會閃）。
  test("the home page has exactly one .btn-accent, the hero start button", () => {
    const source = read("app/page.tsx");
    assert.equal(source.match(/btn-accent/g)?.length ?? 0, 1, "首頁只能有一顆主要按鈕");
    assert.ok(source.indexOf("btn-accent") < source.indexOf('id="features"'), "主要按鈕要是大標題下面那一顆");
  });

  test("the home page navbar start button is not a second primary", () => {
    assert.match(read("app/page.tsx"), /<Navbar (secondaryStartButton|hideStartButton)\s*\/>/);
    const navbar = read("components/layout/Navbar.tsx");
    assert.match(navbar, /secondaryStartButton \? "btn-secondary" : "btn-accent"/);
    // 桌機和手機選單的兩顆都要跟著這個設定，不能寫死 btn-accent
    assert.ok(!navbar.includes('className="btn-accent'), "Navbar 不能寫死 btn-accent");
  });

  test("no pulsing start button on the home page", () => {
    assert.ok(!read("app/page.tsx").includes("animate-pulse-glow"));
  });
});

describe("simulator tabs", () => {
  // 曾經的問題：分頁列只換畫面、不換網址，網址停在舊分頁；之後點頁尾連回那個網址，Next.js 認為沒變，點了沒反應。
  test("tab buttons and arrow keys also update ?tab= in the URL", () => {
    const source = read("app/simulator/page.tsx");
    assert.match(source, /window\.history\.replaceState\(/);
    assert.match(source, /onClick=\{\(\) => selectTab\(id\)\}/);
    assert.ok(!/setActiveTab\(TAB_ORDER/.test(source), "方向鍵也要經過 selectTab");
  });

  // 判斷的規則在 lib/simulatorTabs.ts（tests/simulatorTabs.test.ts 測各種按鍵順序）；這裡只確認頁面有接上、而且看的是 location。
  test("the page uses the tested helpers, and judges URL changes by window.location", () => {
    const source = read("app/simulator/page.tsx");
    assert.match(source, /tabQueryFor\(window\.location\.search, id\)/);
    assert.match(source, /nextTabIndex\(e\.key,/);
    assert.match(source, /classifyTabUrlChange\(\s*tabButtonQuery\.current,\s*window\.location\.search\.replace\(\/\^\\\?\/, ""\),\s*tabSearchParams\.toString\(\),?\s*\)/);
    assert.match(source, /tabButtonQuery\.current = nextPending;/);
    assert.ok(!/tabButtonQuery\.current = null;/.test(source), "不能在 effect 裡一律清掉 pending");
  });
});

describe("scenario save messages", () => {
  // 曾經的問題：「沒有存成功」「沒有刪除成功」和「已儲存」一樣是綠字、一樣大小，失敗看起來像成功。
  test("failures are shown as errors, not in the success colour", () => {
    const page = read("app/simulator/page.tsx");
    for (const prefix of ["沒有存成功", "沒有刪除成功"]) {
      assert.match(page, new RegExp(`showSaveMessage\\("${prefix}[^"]*", "error"\\)`), prefix);
    }
    const manager = read("components/simulator/ScenarioManager.tsx");
    assert.match(manager, /role="alert"/);
    assert.match(manager, /var\(--text-danger\)/);
  });

  // 曾經的問題：成功訊息 2 秒後清空的計時器沒有取消，接著出現的失敗訊息會被它提早清掉。
  test("a new message cancels the pending auto-clear timer", () => {
    const page = read("app/simulator/page.tsx");
    const start = page.indexOf("const showSaveMessage");
    assert.ok(start >= 0);
    const body = page.slice(start, page.indexOf("}, []);", start));
    const clear = body.indexOf("clearTimeout");
    assert.ok(clear >= 0 && clear < body.indexOf("setTimeout"), body);
    // 整頁的 setSaveMessage( 都要在 showSaveMessage 裡面。曾經的寫法只擋 setSaveMessage("…")，但 state 早就改成物件，
    // 字串根本過不了型別檢查；直接寫 setSaveMessage({ text, tone: "error" }) 繞過計時器管理卻抓不到。
    const calls = (text: string) => text.match(/\bsetSaveMessage\(/g)?.length ?? 0;
    assert.ok(calls(body) > 0, "showSaveMessage 裡應該呼叫 setSaveMessage");
    assert.equal(calls(page), calls(body), "訊息都要經過 showSaveMessage");
  });

  // 曾經的問題：刪除成功時什麼都不說，「最多只能存 3 組」的紅框留著，和「已存 2/3 組」同時出現（螢幕閱讀器也聽不到刪除結果）。
  test("a successful delete replaces the previous message with a success message", () => {
    const page = read("app/simulator/page.tsx");
    const start = page.indexOf("const handleDelete");
    assert.ok(start >= 0);
    const body = page.slice(start, page.indexOf("\n  };", start));
    assert.match(body, /removeScenario\(id\)/);
    assert.match(body, /if \(result\.ok\) \{[^}]*showSaveMessage\(`✅ 已刪除「\$\{result\.name\}」`, "success"\)/);
  });

  // 曾經的問題：載入時只補 4 個欄位，舊劇本缺 salaryGrowthRate 就讓整頁崩潰。載入一律經過 lib/scenarios.ts 的 toLoaded*()（tests/scenarios.test.ts 測行為）。
  test("loading a scenario goes through the toLoaded* sanitizers", () => {
    const page = read("app/simulator/page.tsx");
    const start = page.indexOf("const handleLoad");
    assert.ok(start >= 0);
    const body = page.slice(start, page.indexOf("\n  };", start));
    for (const fn of ["toLoadedBasicParams(", "toLoadedHousingParams(", "toLoadedMcParams(", "toLoadedLifeStages("]) {
      assert.ok(body.includes(fn), fn);
    }
    assert.ok(!/\.\.\.(?:saved|scenario)\.(?:params|housingParams|mcParams)/.test(body), "不能把存檔內容原樣展開進 state");
  });
});

// 曾經的問題：按圖上的事件標記只把畫面捲到事件設定，焦點還留在已經捲出畫面的標記上（WCAG 2.4.7、2.4.11），
// 下一次按 Tab 往圖的後面走；螢幕閱讀器按下去也聽不到任何回饋。smooth 捲動也不管「減少動態效果」的設定。
describe("jumping from a chart marker to the event settings", () => {
  test("focus moves to the event (without scrolling twice), and smooth scrolling respects reduced motion", () => {
    const page = read("app/simulator/page.tsx");
    const start = page.indexOf("const handleEventClick");
    assert.ok(start >= 0);
    const body = page.slice(start, page.indexOf("}, []);", start));
    assert.match(body, /element\.focus\(\{ preventScroll: true \}\)/);
    assert.ok(body.indexOf(".focus(") < body.indexOf(".scrollIntoView("), "先移焦點、再捲動");
    assert.match(body, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
    assert.match(body, /behavior: reduceMotion \? "auto" : "smooth"/);
  });

  test("the event box can take focus from script only, and says which event it is", () => {
    const source = read("components/simulator/BasicTab.tsx");
    const start = source.indexOf("id={`life-event-${ev.year}-${i}`}");
    assert.ok(start >= 0);
    const tag = source.slice(start, source.indexOf(">", start));
    assert.match(tag, /tabIndex=\{-1\}/, "按 Tab 不會多停一站");
    assert.match(tag, /role="group"/);
    assert.match(tag, /aria-label=\{`人生事件 \$\{i \+ 1\}：/);
    assert.match(tag, /focus-visible:ring-2 focus-visible:ring-\[var\(--accent-primary\)\]/, "用鍵盤跳過來時看得到焦點（量過對比的強調色）");
  });
});

/** components/simulator/ 裡每一個 <SliderInput …/> 的屬性（只取 name="…" 與 name={…} 兩種寫法） */
function sliderInputs(): { file: string; attrs: Record<string, string> }[] {
  const dir = join(ROOT, "components", "simulator");
  const out: { file: string; attrs: Record<string, string> }[] = [];
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
    const source = readFileSync(join(dir, name), "utf8");
    for (const m of source.matchAll(/<SliderInput\b([\s\S]*?)\/>/g)) {
      const attrs: Record<string, string> = {};
      for (const a of m[1].matchAll(/(\w+)=(?:"([^"]*)"|\{([^{}]*(?:\([^()]*\)[^{}]*)*)\})/g)) attrs[a[1]] = a[2] ?? a[3];
      out.push({ file: name, attrs });
    }
  }
  return out;
}

const RANGE_TABLES: Record<string, Readonly<Record<string, FieldRange>>> = {
  BASIC_FIELD_RANGES,
  HOUSING_FIELD_RANGES,
  MC_FIELD_RANGES,
  GOAL_FIELD_RANGES,
};

describe("money inputs have an upper limit", () => {
  // 曾經的問題：滑桿旁的數字框和人生事件金額沒有上限，打 1.5e308 時滑桿上限變成 Infinity、讀數露出科學記號
  test("the number box next to each slider is capped at the field's own hardMax", () => {
    const source = read("components/simulator/SimulatorInputs.tsx");
    const start = source.indexOf("export function SliderInput");
    const block = source.slice(start, source.indexOf("export function", start + 10));
    const input = block.slice(block.indexOf("<FormattedNumberInput"), block.indexOf("/>", block.indexOf("<FormattedNumberInput")));
    assert.match(input, /\bmax=\{hardMax\}/);
    assert.match(block, /Math\.min\(hardMax, roundToDecimals\(localValue \+ step/, "＋ 按鈕也不能超過上限");
    assert.match(block, /\bhardMax: number;/, "每個欄位都要給自己的上限（必填）");
  });

  // 曾經的問題：滑桿旁的數字框不分欄位，一律用金額上限 1,000 兆。投資報酬率打 200% 時統計卡寫「3.884527967770364e+22 億」，
  // 比較年數打 5 萬時分頁卡住。現在金額欄位用 MAX_MONEY_INPUT，其他欄位用 lib/defaults.ts 的範圍表（載入劇本也用同一份）。
  test("every slider has its own hard max: money uses MAX_MONEY_INPUT, percentages and years use the range table", () => {
    const sliders = sliderInputs();
    assert.ok(sliders.length >= 30, `找到 ${sliders.length} 個滑桿`);
    for (const { file, attrs } of sliders) {
      const where = `${file} ${attrs.id}`;
      assert.ok(attrs.hardMax, `${where} 沒有 hardMax`);
      if (attrs.unit === "元") {
        assert.equal(attrs.hardMax, "MAX_MONEY_INPUT", where);
        continue;
      }
      assert.notEqual(attrs.hardMax, "MAX_MONEY_INPUT", `${where} 不是金額，不能用金額上限`);
      // 唯一上限跟著別的欄位變的滑桿：第一次大跌在第幾年 ≤ 計畫年數，數字框上限和滑桿最大值一樣。
      // 只放行這一個（曾經寫成「hardMax 等於 max 就跳過」，任何滑桿寫 max={50} hardMax={50} 都能繞過下面的檢查）
      if (attrs.id === "blackSwanYear") {
        assert.equal(attrs.max, "basicParams.investmentYears", where);
        assert.equal(attrs.hardMax, "basicParams.investmentYears", where);
        assert.equal(Number(attrs.min), MC_FIELD_RANGES.blackSwanYear.min, where);
        continue;
      }
      const m = attrs.hardMax.match(/^(\w+_FIELD_RANGES)\.(\w+)\.max$/);
      assert.ok(m, `${where} 的 hardMax 要取自 lib/defaults.ts 的範圍表：${attrs.hardMax}`);
      assert.equal(m[2], attrs.id, `${where} 用了別的欄位的範圍`);
      const range = RANGE_TABLES[m[1]]?.[m[2]];
      assert.ok(range, `${where}：${m[1]} 沒有 ${m[2]}`);
      assert.equal(Number(attrs.min), range.min, `${where} 滑桿的最小值要和範圍表一樣（數字框和載入劇本用同一個下限）`);
      if (/^-?[\d.]+$/.test(attrs.max)) assert.ok(range.max >= Number(attrs.max), `${where} 的上限比滑桿的最大值還小`);
    }
  });

  // 曾經的問題：滑桿第一次出現時上限一律是 max；切回分頁、先載入劇本再打開分頁時，數字框寫 75、滑桿卡在 50
  test("a slider that first appears with a value above its max grows right away", () => {
    const source = read("components/simulator/SimulatorInputs.tsx");
    assert.match(source, /const \[currentMax, setCurrentMax\] = useState\(\(\) => initialSliderMax\(value, max, hardMax\)\);/);
  });

  // 曾經的問題：事件年份只有 Math.max(1, …)，沒有上限也不檢查是不是有限數；人生階段的結束年打了不是數字會變成 NaN
  test("life event years, durations and life stage end years use the same ranges as loading", () => {
    const basic = read("components/simulator/BasicTab.tsx");
    assert.match(basic, /year: clampToRange\(Math\.ceil\(Number\(e\.target\.value\)\), EVENT_FIELD_RANGES\.year\)/);
    assert.match(basic, /duration: clampToRange\(Math\.ceil\(Number\(e\.target\.value\)\), EVENT_FIELD_RANGES\.duration\)/);
    assert.match(basic, /min=\{EVENT_FIELD_RANGES\.year\.min\}\s*max=\{EVENT_FIELD_RANGES\.year\.max\}/);
    assert.match(basic, /min=\{EVENT_FIELD_RANGES\.duration\.min\}\s*max=\{EVENT_FIELD_RANGES\.duration\.max\}/);
    assert.doesNotMatch(basic, /Math\.max\(1, Number\(e\.target\.value\)\)/);
    const page = read("app/simulator/page.tsx");
    assert.match(page, /endYear: clampToRange\(Number\(e\.target\.value\), LIFE_STAGE_RANGES\.endYear\)/);
    assert.match(page, /min=\{LIFE_STAGE_RANGES\.endYear\.min\} max=\{LIFE_STAGE_RANGES\.endYear\.max\}/);
  });

  // 曾經的問題：1,000 種未來試算的初始值寫在頁面裡，tests/scenarios.test.ts 另外抄一份；頁面改了，測試不會發現
  test("the Monte Carlo defaults come from lib/defaults.ts", () => {
    const page = read("app/simulator/page.tsx");
    assert.match(page, /useState<MCParams>\(newDefaultMcParams\)/);
    assert.doesNotMatch(page, /volatility: 15,/);
  });

  test("the number boxes without a slider take their range from the same table", () => {
    const page = read("app/simulator/page.tsx");
    for (const field of ["investmentYears", "annualReturn", "inflationRate", "salaryGrowthRate"]) {
      const start = page.indexOf(`onChange={(v) => updateBasic("${field}", v)}`);
      assert.ok(start >= 0, field);
      const tag = page.slice(start, page.indexOf("/>", start));
      assert.match(tag, new RegExp(`min=\\{BASIC_FIELD_RANGES\\.${field}\\.min\\} max=\\{BASIC_FIELD_RANGES\\.${field}\\.max\\}`), field);
    }
  });

  // 曾經的問題：外部帶進來的值（載入以前存的劇本）沒有經過輸入框的上限，Math.ceil(value × 1.5) 讓滑桿上限變成 Infinity
  test("every place that grows the slider goes through expandedSliderMax", () => {
    const source = read("components/simulator/SimulatorInputs.tsx");
    const start = source.indexOf("export function SliderInput");
    const block = source.slice(start, source.indexOf("export function", start + 10)).replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(block, /Math\.ceil\(/, "不要自己算 Math.ceil(v × 1.5)");
    assert.equal(block.match(/setCurrentMax\(expandedSliderMax\(/g)?.length, 3, "外部的值、＋ 按鈕、輸入框三處");
  });

  test("life event amounts are clamped", () => {
    const source = read("components/simulator/BasicTab.tsx");
    assert.match(source, /amount: clampMoneyInput\(Number\(e\.target\.value\)\)/);
  });
});

describe("footer", () => {
  // 曾經的問題：頁尾的分頁連結用 <a>，在試算頁上點它會整頁重新載入，剛填的數字全部消失。
  test("links into the simulator use next/link instead of <a>", () => {
    const source = read("components/layout/Footer.tsx");
    assert.ok(!/<a\s+href="\/simulator/.test(source));
    assert.match(source, /<Link href="\/simulator\?tab=goal"/);
  });
});

describe("reduced motion", () => {
  test("animation delays are reset, so delayed content is not invisible for a moment", () => {
    const css = read("app/globals.css");
    const start = css.indexOf("@media (prefers-reduced-motion: reduce)");
    assert.ok(start >= 0);
    const block = css.slice(start, css.indexOf("\n}", start));
    assert.match(block, /animation-delay:\s*0s\s*!important/);
    assert.match(block, /transition-delay:\s*0s\s*!important/);
  });
});
