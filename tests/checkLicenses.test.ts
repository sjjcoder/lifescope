// scripts/check-licenses.mjs 的授權判斷測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { IMAGE_IMPORT, excludedReason, findImageImports, isAllowed, licenseOf } from "../scripts/check-licenses.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "check-licenses.mjs");

describe("license policy", () => {
  test("plain allowed licenses pass, case-insensitively", () => {
    for (const id of ["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD", "CC0-1.0", "Unlicense", "BlueOak-1.0.0", "Python-2.0", "PSF-2.0", "MIT-CMU", "HPND", "mit"]) {
      assert.equal(isAllowed(id), true, id);
    }
  });

  test("copyleft, noncommercial and unknown licenses fail", () => {
    for (const id of ["GPL-3.0-only", "AGPL-3.0-or-later", "SSPL-1.0", "CC-BY-NC-4.0", "LGPL-3.0-or-later", "MPL-2.0", "CC-BY-4.0", "UNLICENSED", "SEE LICENSE IN LICENSE.md", "", "BSD"]) {
      assert.equal(isAllowed(id), false, id);
    }
  });

  test("OR passes when one option is allowed; AND needs every part", () => {
    assert.equal(isAllowed("(MIT OR GPL-3.0-only)"), true);
    assert.equal(isAllowed("GPL-2.0-only OR Apache-2.0"), true);
    assert.equal(isAllowed("MIT AND ISC"), true);
    assert.equal(isAllowed("MIT AND GPL-3.0-only"), false);
    assert.equal(isAllowed("(MIT AND ISC) OR GPL-3.0-only"), true);
    assert.equal(isAllowed("MIT AND (ISC OR GPL-3.0-only)"), true);
    assert.equal(isAllowed("MIT AND (GPL-2.0-only OR AGPL-3.0-only)"), false);
  });

  test("WITH exceptions and the old + suffix look at the base license", () => {
    assert.equal(isAllowed("Apache-2.0 WITH LLVM-exception"), true);
    assert.equal(isAllowed("apache-2.0 with llvm-exception"), true);
    assert.equal(isAllowed("(Apache-2.0 WITH LLVM-exception) OR GPL-3.0-only"), true);
    assert.equal(isAllowed("GPL-2.0-only WITH Classpath-exception-2.0"), false);
    assert.equal(isAllowed("Apache-2.0+"), true);
    assert.equal(isAllowed("LGPL-2.1+"), false);
  });

  // 曾經的漏洞：WITH 後面不管寫什麼都只看主授權，所以加限制的條款和格式錯誤的運算式都會通過。
  test("WITH exceptions outside the allowed list fail even on an allowed base", () => {
    assert.equal(isAllowed("Apache-2.0 WITH Commons-Clause"), false);
    assert.equal(isAllowed("MIT WITH LicenseRef-NonCommercial"), false);
    assert.equal(isAllowed("MIT AND Apache-2.0 WITH Commons-Clause"), false);
    // 有條件允許的 extra 只放寬授權，不放寬例外
    assert.equal(isAllowed("MPL-2.0 WITH Commons-Clause", ["MPL-2.0"]), false);
  });

  test("broken expressions count as unknown", () => {
    for (const text of ["(MIT", "MIT)", "MIT OR", "AND MIT", "MIT WITH", "MIT WITH AND", "MIT WITH OR", "MIT WITH WITH", "MIT WITH (", "MIT ISC"]) {
      assert.equal(isAllowed(text), false, text);
    }
  });

  test("extra licenses only widen the policy for that package", () => {
    assert.equal(isAllowed("Apache-2.0 AND LGPL-3.0-or-later", ["LGPL-3.0-or-later"]), true);
    assert.equal(isAllowed("Apache-2.0 AND LGPL-3.0-or-later AND GPL-3.0-only", ["LGPL-3.0-or-later"]), false);
    assert.equal(isAllowed("MPL-2.0", ["MPL-2.0"]), true);
  });

  test("licenseOf reads string, legacy object and legacy array forms", () => {
    assert.equal(licenseOf({ license: " MIT " }), "MIT");
    assert.equal(licenseOf({ license: { type: "ISC" } }), "ISC");
    assert.equal(licenseOf({ licenses: [{ type: "MIT" }] }), "MIT");
    assert.equal(licenseOf({ licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] }), "(MIT OR Apache-2.0)");
    assert.equal(licenseOf({ licenses: ["BSD-3-Clause"] }), "BSD-3-Clause");
    assert.equal(licenseOf({}), "");
    assert.equal(licenseOf({ license: 42 }), "");
  });

  test("source scan spots next/image and sharp imports but not look-alikes", () => {
    const hits = [
      'import Image from "next/image";',
      "import Image from 'next/legacy/image'",
      'const Image = await import("next/image")',
      'const sharp = require("sharp")',
      'import sharp from "sharp";',
      // 帶副檔名的寫法：node_modules/next/image.js 與 next/legacy/image.js 都存在，照樣解析得到
      'import Image from "next/image.js";',
      "import Image from 'next/legacy/image.js'",
      // 反引號的動態 import
      "const Image = await import(`next/image`)",
      "const sharp = require(`sharp`)",
    ];
    for (const line of hits) assert.equal(IMAGE_IMPORT.test(line), true, line);
    const misses = [
      'import { ImageResponse } from "next/og";',
      'import Link from "next/link";',
      'const label = "next/image is not used here";',
      'import sharpen from "sharpen";',
      'import Imagery from "next/imagery";',
      "const label = `next/image is not used here`;",
    ];
    for (const line of misses) assert.equal(IMAGE_IMPORT.test(line), false, line);
  });

  test("source scan skips build output, tests and scripts only at the repo root", () => {
    const root = mkdtempSync(join(tmpdir(), "lifescope-license-scan-"));
    const uses = 'import Image from "next/image";\n';
    const files: Record<string, string> = {
      // 根目錄的建置輸出、測試、工具腳本：不掃
      "out/page.js": uses,
      "build/page.js": uses,
      "coverage/report.js": uses,
      "tests/x.ts": uses,
      "scripts/x.mjs": uses,
      "node_modules/pkg/index.js": uses,
      "app/page.test.tsx": uses,
      // 網站程式裡剛好叫 out／build／coverage 的資料夾：要掃
      "app/coverage/page.tsx": uses,
      "components/build/Logo.tsx": uses,
      "lib/out/helper.ts": uses,
      // 沒有引用的檔案
      "app/page.tsx": 'import Link from "next/link";\n',
    };
    try {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), content);
      }
      assert.deepEqual(findImageImports(root), ["app/coverage/page.tsx", "components/build/Logo.tsx", "lib/out/helper.ts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// 圖表從 Recharts 換成 Chart.js（2026-12）：Recharts 的 MIT 授權沒問題，但不符合本專案的開源選用條件，不能再被裝回來。
describe("excluded packages", () => {
  test("recharts and its helper packages are excluded whatever their license", () => {
    for (const name of ["recharts", "recharts-scale"]) assert.ok(excludedReason(name), name);
    for (const name of ["chart.js", "@kurkle/color", "react", "my-recharts", "recharts2"]) assert.equal(excludedReason(name), null, name);
  });

  test("the check fails when the lockfile still has recharts, even if it is not installed here", () => {
    const root = mkdtempSync(join(tmpdir(), "lifescope-license-excluded-"));
    try {
      mkdirSync(join(root, "scripts"));
      mkdirSync(join(root, "node_modules"));
      copyFileSync(SCRIPT, join(root, "scripts", "check-licenses.mjs"));
      const lock = (packages: Record<string, unknown>) =>
        writeFileSync(join(root, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "x" }, ...packages } }));
      const run = () => spawnSync(process.execPath, [join(root, "scripts", "check-licenses.mjs")], { encoding: "utf8" });

      lock({ "node_modules/chart.js": { version: "4.6.2", license: "MIT" } });
      const ok = run();
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);

      lock({ "node_modules/chart.js": { version: "4.6.2", license: "MIT" }, "node_modules/recharts": { version: "3.10.1", license: "MIT" } });
      const bad = run();
      assert.equal(bad.status, 1, bad.stdout + bad.stderr);
      assert.match(bad.stderr, /recharts@3\.10\.1：不符合本專案的開源選用條件/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
