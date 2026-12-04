// lib/site.ts 的 Scope 免費小工具名單測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { FAMILY_HUB, FAMILY_TOOLS, SELF_FAMILY_ID, SITE, otherFamilyTools } from "../lib/site.ts";

describe("family list", () => {
  test("ids are unique and LifeScope itself is in the list", () => {
    const ids = FAMILY_TOOLS.map((tool) => tool.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes(SELF_FAMILY_ID));
  });

  test("otherFamilyTools skips LifeScope and tools without a url", () => {
    const others = otherFamilyTools();
    assert.ok(others.length > 0);
    for (const tool of others) {
      assert.notEqual(tool.id, SELF_FAMILY_ID);
      assert.notEqual(tool.url, "");
    }
    const expected = FAMILY_TOOLS.filter((tool) => tool.id !== SELF_FAMILY_ID && tool.url !== "").map((tool) => tool.id);
    assert.deepEqual(others.map((tool) => tool.id), expected);
  });

  test("links are https and carry no query string or tracking params", () => {
    const urls = [FAMILY_HUB.url, SITE.hubUrl, ...FAMILY_TOOLS.map((tool) => tool.url).filter((url) => url !== "")];
    for (const raw of urls) {
      const url = new URL(raw);
      assert.equal(url.protocol, "https:", raw);
      assert.equal(url.search, "", raw);
      assert.equal(url.hash, "", raw);
    }
  });

  test("every tool has the user-facing text filled in", () => {
    for (const tool of FAMILY_TOOLS) {
      assert.ok(tool.name.trim() !== "", tool.id);
      assert.ok(tool.oneLine.trim() !== "", tool.id);
      assert.ok(tool.forWho.trim() !== "", tool.id);
      assert.ok(tool.kind.trim() !== "", tool.id);
    }
  });

  test("thescopeLineUrl still comes from the Thescope entry", () => {
    const thescope = FAMILY_TOOLS.find((tool) => tool.id === "thescope");
    assert.equal(SITE.thescopeLineUrl, thescope?.url ?? "");
  });

  test("site description no longer says 開源 (the license is noncommercial)", () => {
    assert.ok(!SITE.description.includes("開源"));
    assert.ok(SITE.description.includes("原始碼公開"));
  });

  test("site description uses the plain-language glossary, not jargon", () => {
    // 搜尋結果與連結預覽是很多人第一眼看到的字，和首頁一樣不用術語
    for (const jargon of ["平行宇宙", "壓力測試", "模擬器"]) {
      assert.ok(!SITE.description.includes(jargon), jargon);
    }
    assert.ok(SITE.description.includes("1,000 種未來（蒙地卡羅）"));
    // 中文句子用全形標點
    assert.ok(!/[一-鿿][,;:]/.test(SITE.description), "half-width punctuation after a Chinese character");
  });
});
