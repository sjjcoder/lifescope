// 易讀標準（Scope 易讀標準 v1）的回歸檢查：直接讀頁面原始碼，鎖住審查修過的地方。執行：npm test
// 頁面是 .tsx，node 的 type stripping 載入不了，所以用讀文字的方式檢查。
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import * as labels from "../lib/labels.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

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
