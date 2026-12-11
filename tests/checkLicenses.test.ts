// scripts/check-licenses.mjs 的授權判斷測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  IMAGE_IMPORT,
  SHIPPED_DEV_PACKAGES,
  excludedReason,
  findImageImports,
  isAllowed,
  licenseOf,
  noticePackages,
  noticesProblems,
} from "../scripts/check-licenses.mjs";
import { renderNotices } from "../scripts/generate-notices.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(ROOT, "scripts", "check-licenses.mjs");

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

  // 曾經的漏洞：只比對 recharts、recharts-*。@recharts/devtools 的維護者和 recharts 完全相同，
  // 而且它把 recharts 列為選用的 peer 相依，單獨裝它不會把 recharts 帶進 lockfile，檢查照樣通過。
  test("packages under the @recharts/ scope are excluded too (same maintainers)", () => {
    for (const name of ["@recharts/devtools", "@recharts/anything"]) assert.ok(excludedReason(name), name);
    for (const name of ["@types/recharts-scale", "@my/recharts", "@rechartsx/devtools"]) assert.equal(excludedReason(name), null, name);
  });

  test("the check fails when the lockfile still has recharts, even if it is not installed here", () => {
    const root = tempRepo("lifescope-license-excluded-");
    try {
      // recharts 只在開發時用（dev）：授權聲明不用列它，失敗的原因只會是「不採用」
      root.notices("套件：chart.js@4.6.2\n");
      root.lock({ "node_modules/chart.js": { version: "4.6.2", license: "MIT" } });
      const ok = root.run();
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);

      root.lock({ "node_modules/chart.js": { version: "4.6.2", license: "MIT" }, "node_modules/recharts": { version: "3.10.1", license: "MIT", dev: true } });
      const bad = root.run();
      assert.equal(bad.status, 1, bad.stdout + bad.stderr);
      assert.match(bad.stderr, /recharts@3\.10\.1：不符合本專案的開源選用條件/);
      assert.doesNotMatch(bad.stderr, /第三方授權聲明/);
    } finally {
      root.remove();
    }
  });
});

/** 暫存的 repo：只有 scripts/check-licenses.mjs、空的 node_modules、自訂的 lockfile 與授權聲明檔 */
function tempRepo(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "node_modules"));
  mkdirSync(join(dir, "public"));
  copyFileSync(SCRIPT, join(dir, "scripts", "check-licenses.mjs"));
  return {
    lock: (packages: Record<string, unknown>) =>
      writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "x" }, ...packages } })),
    notices: (text: string) => writeFileSync(join(dir, "public", "third-party-notices.txt"), text),
    run: () => spawnSync(process.execPath, [join(dir, "scripts", "check-licenses.mjs")], { encoding: "utf8" }),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

// 曾經的問題：正式建置把 Chart.js、@kurkle/color（以及 React、Next）註解裡的 MIT 著作權聲明拿掉了，網站上也沒有第三方授權聲明，
// 但 MIT 要求散布時附上著作權聲明與授權條文。現在由 scripts/generate-notices.mjs 產生 public/third-party-notices.txt，
// check:licenses 檢查它有沒有漏掉正式相依，頁尾連過去。
describe("third-party notices", () => {
  const lockPackages = {
    "": { name: "lifescope" },
    "node_modules/chart.js": { version: "4.6.2", license: "MIT" },
    "node_modules/@kurkle/color": { version: "0.6.6", license: "MIT" },
    "node_modules/next/node_modules/postcss": { version: "8.5.23", license: "MIT" },
    "node_modules/eslint": { version: "9.0.0", license: "MIT", dev: true },
    "node_modules/sharp": { version: "0.35.5", license: "Apache-2.0", optional: true },
    "node_modules/@next/swc-linux-x64-gnu": { version: "16.4.6", license: "MIT", optional: true, os: ["linux"], cpu: ["x64"] },
    "node_modules/detect-libc": { version: "2.1.2", license: "Apache-2.0", devOptional: true },
    "node_modules/local": { resolved: "../local", link: true },
  };

  test("only packages always installed in production are listed (no dev, optional or platform builds), by name@version", () => {
    assert.deepEqual(
      noticePackages(lockPackages).map((pkg) => `${pkg.name}@${pkg.version}`),
      ["@kurkle/color@0.6.6", "chart.js@4.6.2", "postcss@8.5.23"],
    );
    assert.deepEqual(noticePackages(null), []);
  });

  // 曾經的問題：只列正式相依，漏了 tailwindcss。它只在建置時安裝（lockfile 標 dev），但 preflight.css、theme.css 原樣併進網站的 CSS，
  // 檔頭的 MIT 聲明在正式建置時被拿掉，網站上也沒有它的授權聲明。
  test("dev packages whose build output reaches the browser are listed too; other dev packages are not", () => {
    const withTailwind = {
      ...lockPackages,
      "node_modules/tailwindcss": { version: "4.3.3", license: "MIT", dev: true },
      "node_modules/@tailwindcss/postcss": { version: "4.3.3", license: "MIT", dev: true },
    };
    assert.deepEqual(
      noticePackages(withTailwind).map((pkg) => `${pkg.name}@${pkg.version}`),
      ["@kurkle/color@0.6.6", "chart.js@4.6.2", "postcss@8.5.23", "tailwindcss@4.3.3"],
      "tailwindcss 要列；@tailwindcss/postcss（只在建置時跑的外掛）和 eslint 不列",
    );
    assert.deepEqual(SHIPPED_DEV_PACKAGES.map((item) => item.name), ["tailwindcss"]);
    for (const item of SHIPPED_DEV_PACKAGES) assert.ok(item.reason.length > 0, `${item.name} 要寫明理由`);
  });

  test("noticesProblems reports missing packages and stale versions", () => {
    const packages = noticePackages(lockPackages);
    const complete = renderNotices(packages, () => ({ license: ["MIT License text"], notice: [], manifest: {} }));
    assert.deepEqual(noticesProblems(complete, packages), { missing: [], extra: [] });
    const stale = complete.replace("套件：chart.js@4.6.2", "套件：chart.js@4.6.1");
    assert.deepEqual(noticesProblems(stale, packages), { missing: ["chart.js@4.6.2"], extra: ["chart.js@4.6.1"] });
    // Windows 上 git 可能把換行換成 CRLF，照樣讀得到
    assert.deepEqual(noticesProblems(complete.replace(/\n/g, "\r\n"), packages), { missing: [], extra: [] });
  });

  test("the generated file has the license text, NOTICE files, and an honest line when a package ships no license file", () => {
    const text = renderNotices(
      [
        { name: "a", version: "1.0.0", license: "MIT", lockPath: "node_modules/a" },
        { name: "b", version: "2.0.0", license: "Apache-2.0", lockPath: "node_modules/b" },
      ],
      (lockPath) =>
        lockPath === "node_modules/a"
          ? { license: [], notice: [], manifest: { author: "Someone", repository: "github:someone/a" } }
          : { license: ["Apache License 2.0"], notice: ["b NOTICE"], manifest: {} },
    );
    assert.ok(text.startsWith("﻿"), "開頭有 BOM，瀏覽器才會用 UTF-8 顯示中文");
    assert.match(text, /套件：a@1\.0\.0\n授權：MIT\n網址：https:\/\/github\.com\/someone\/a\n/);
    assert.match(text, /這個套件沒有附授權全文。package\.json 標示的授權是 MIT，作者是 Someone。/);
    assert.match(text, /套件：b@2\.0\.0\n授權：Apache-2\.0\n-+\n\nApache License 2\.0\n\nNOTICE：\n\nb NOTICE\n/);
  });

  test("the committed public/third-party-notices.txt lists every production package in package-lock.json", () => {
    const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
    const packages = noticePackages(lock.packages);
    for (const name of ["chart.js", "@kurkle/color", "react", "react-dom", "next", "tailwindcss"]) {
      assert.ok(packages.some((pkg) => pkg.name === name), `${name} 要列在授權聲明裡`);
    }
    const text = readFileSync(join(ROOT, "public", "third-party-notices.txt"), "utf8");
    assert.deepEqual(noticesProblems(text, packages), { missing: [], extra: [] }, "執行 npm run notices 重新產生");
    assert.match(text, /Copyright \(c\) 2018-2024 Jukka Kurkela/, "@kurkle/color 的著作權聲明");
    assert.match(text, /Chart\.js Contributors/, "Chart.js 的著作權聲明");
    assert.match(text, /套件：tailwindcss@[\d.]+\r?\n授權：MIT\r?\n[\s\S]*?Copyright \(c\) Tailwind Labs, Inc\./, "tailwindcss 的著作權聲明");
  });

  test("the check fails when the notices file is missing or out of date", () => {
    const root = tempRepo("lifescope-license-notices-");
    try {
      root.lock({ "node_modules/chart.js": { version: "4.6.2", license: "MIT" }, "node_modules/eslint": { version: "9.0.0", license: "MIT", dev: true } });
      const missingFile = root.run();
      assert.equal(missingFile.status, 1, missingFile.stdout + missingFile.stderr);
      assert.match(missingFile.stderr, /找不到 public\/third-party-notices\.txt/);

      root.notices("套件：chart.js@4.6.1\n");
      const stale = root.run();
      assert.equal(stale.status, 1, stale.stdout + stale.stderr);
      assert.match(stale.stderr, /沒有列到：chart\.js@4\.6\.2/);
      assert.match(stale.stderr, /列了已經不用的：chart\.js@4\.6\.1/);
      assert.match(stale.stderr, /npm run notices/);

      root.notices("套件：chart.js@4.6.2\n");
      const ok = root.run();
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    } finally {
      root.remove();
    }
  });

  test("the footer links to the notices file", () => {
    const footer = readFileSync(join(ROOT, "components", "layout", "Footer.tsx"), "utf8");
    assert.match(footer, /<a href="\/third-party-notices\.txt"[^>]*>第三方套件授權<\/a>/);
  });
});
