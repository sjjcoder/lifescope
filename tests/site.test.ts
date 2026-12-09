// lib/site.ts 的 Scope 免費小工具名單測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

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

// 使用者決定（2026-12）：不邀約、不洽談商業授權。授權條款本文（PolyForm Noncommercial）與著作權歸屬不變，
// 只拿掉「如需商業授權，請聯絡著作權人另行洽談」這類附註；要聯絡就用 GitHub Issues（README 已寫）。
describe("no invitation to negotiate a commercial license", () => {
  test("LICENSE, README, app/ and components/ do not offer commercial licensing", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const list = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? list(full) : /\.(tsx?|md)$/.test(name) ? [full] : [];
      });
    const files = [
      join(root, "LICENSE"),
      join(root, "README.md"),
      join(root, "backend", "README.md"),
      join(root, "backend", "report", "README.md"),
      ...list(join(root, "app")),
      ...list(join(root, "components")),
    ];
    // 「Noncommercial License」是授權的名稱，不算邀約，所以 commercial 前面不能接著字母
    const offers = /商業授權|商用授權|授權洽談|另行洽談|(?<![\w-])commercial licen[cs](?:e|ing)|licensing inquir/i;
    const found = files.filter((f) => offers.test(readFileSync(f, "utf8"))).map((f) => relative(root, f));
    assert.deepEqual(found, []);

    const license = readFileSync(join(root, "LICENSE"), "utf8");
    assert.ok(license.startsWith("# PolyForm Noncommercial License 1.0.0"), "授權條款本身不變");
    assert.match(license, /Required Notice: Copyright \(c\) 2026 LifeScope/, "著作權歸屬不變");
  });
});
