// lib/simulatorTabs.ts（試算頁分頁列與網址 ?tab= 同步）測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { TAB_ORDER, classifyTabUrlChange, nextTabIndex, tabFromParam, tabQueryFor } from "../lib/simulatorTabs.ts";

describe("tab <-> URL", () => {
  test("?tab= maps to a tab; anything else is the basic tab", () => {
    assert.equal(tabFromParam("goal"), "goal");
    assert.equal(tabFromParam("mc"), "mc");
    assert.equal(tabFromParam("housing"), "housing");
    for (const v of [null, "", "basic", "MC", "x"]) assert.equal(tabFromParam(v), "basic", String(v));
  });

  test("the basic tab removes ?tab= (same URL as the footer link /simulator); other tabs set it", () => {
    assert.equal(tabQueryFor("", "goal"), "tab=goal");
    assert.equal(tabQueryFor("?tab=goal", "mc"), "tab=mc");
    assert.equal(tabQueryFor("?tab=mc", "basic"), "");
    assert.equal(tabQueryFor("?ref=a&tab=mc", "housing"), "ref=a&tab=housing", "其他參數要保留");
  });

  test("no URL change when the URL already points at that tab", () => {
    assert.equal(tabQueryFor("", "basic"), null);
    assert.equal(tabQueryFor("?tab=goal", "goal"), null);
    assert.equal(tabQueryFor("tab=goal", "goal"), null);
  });

  test("arrow keys wrap around; Home and End jump to the ends; other keys are ignored", () => {
    const n = TAB_ORDER.length;
    assert.equal(nextTabIndex("ArrowRight", 0, n), 1);
    assert.equal(nextTabIndex("ArrowRight", n - 1, n), 0);
    assert.equal(nextTabIndex("ArrowLeft", 0, n), n - 1);
    assert.equal(nextTabIndex("Home", 2, n), 0);
    assert.equal(nextTabIndex("End", 0, n), n - 1);
    assert.equal(nextTabIndex("Enter", 1, n), null);
    assert.equal(nextTabIndex("ArrowRight", 0, 0), null);
  });
});

/**
 * 模擬頁面上的一連串事件，回傳每次 effect 的判斷：
 * - press(q)：分頁列 replaceState，location 立刻變成 q，pending 記成 q
 * - link(q)：頁尾 Link 導覽，commit 時 location 變成 q（不碰 pending）
 * - commit(q)：React commit 了 searchParams = q，接著跑 effect（呼叫 classifyTabUrlChange）
 */
function simulate(steps: Array<["press" | "link" | "commit", string]>) {
  let pending: string | null = null;
  let location = "";
  const scrolls: Array<{ committed: string; scrolled: boolean }> = [];
  for (const [kind, q] of steps) {
    if (kind === "press") {
      pending = q;
      location = q;
    } else if (kind === "link") {
      location = q;
    } else {
      const result = classifyTabUrlChange(pending, location, q);
      pending = result.nextPending;
      scrolls.push({ committed: q, scrolled: !result.fromTabButton });
    }
  }
  return { scrolls, pending };
}

describe("classifyTabUrlChange (scroll back to the top only for footer links)", () => {
  // 曾經的問題：快速按兩下方向鍵，第一下的 commit 和它的 effect 之間夾了第二下，
  // 第一個 commit 被誤判成頁尾連結：焦點被拉回前一個分頁，畫面捲到最上面。
  test("a second key press between a commit and its effect does not scroll", () => {
    const { scrolls, pending } = simulate([
      ["press", "tab=goal"],
      ["press", "tab=mc"], // 第一下已經 commit，effect 還沒跑
      ["commit", "tab=goal"],
      ["commit", "tab=mc"],
    ]);
    assert.deepEqual(scrolls, [
      { committed: "tab=goal", scrolled: false },
      { committed: "tab=mc", scrolled: false },
    ]);
    assert.equal(pending, null, "commit 到最後那一份才清掉");
  });

  test("two key presses merged into one commit do not scroll and leave nothing behind", () => {
    const { scrolls, pending } = simulate([
      ["press", "tab=goal"],
      ["press", "tab=mc"],
      ["commit", "tab=mc"],
    ]);
    assert.deepEqual(scrolls, [{ committed: "tab=mc", scrolled: false }]);
    assert.equal(pending, null);
  });

  // 不能改成「記一整組 pending、commit 時逐一刪掉」：中間那份永遠不會 commit，一直留著，
  // 之後頁尾連到那個網址會被誤判成分頁列自己改的，點了不捲、焦點也不移。
  test("after basic -> goal -> basic is merged away, footer links still scroll", () => {
    const { scrolls } = simulate([
      ["press", "tab=goal"],
      ["press", ""], // 回到 basic：網址和原本一樣，searchParams 沒變，effect 不會跑
      ["link", "tab=goal"],
      ["commit", "tab=goal"],
      ["link", ""],
      ["commit", ""],
    ]);
    assert.deepEqual(scrolls, [
      { committed: "tab=goal", scrolled: true },
      { committed: "", scrolled: true },
    ]);
  });

  test("a plain footer link scrolls; a tab button press does not", () => {
    assert.deepEqual(simulate([["link", "tab=housing"], ["commit", "tab=housing"]]).scrolls, [
      { committed: "tab=housing", scrolled: true },
    ]);
    assert.deepEqual(simulate([["press", "tab=housing"], ["commit", "tab=housing"]]).scrolls, [
      { committed: "tab=housing", scrolled: false },
    ]);
  });

  test("a footer link right after a tab press is still treated as a link", () => {
    const { scrolls, pending } = simulate([
      ["press", "tab=goal"],
      ["commit", "tab=goal"],
      ["link", "tab=housing"],
      ["commit", "tab=housing"],
    ]);
    assert.deepEqual(scrolls, [
      { committed: "tab=goal", scrolled: false },
      { committed: "tab=housing", scrolled: true },
    ]);
    assert.equal(pending, null);
  });
});
