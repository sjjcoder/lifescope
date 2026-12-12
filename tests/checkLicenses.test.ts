// scripts/check-licenses.mjs 的授權判斷測試。執行：npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FONT_NOTICES,
  IMAGE_IMPORT,
  LICENSE_TEXT_BEGIN,
  LICENSE_TEXT_END,
  SHIPPED_DEV_PACKAGES,
  excludedReason,
  findGoogleFonts,
  fontNoticeHeading,
  fontNoticeProblems,
  licenseBody,
  readLicenseText,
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
    write: (path: string, text: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    },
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

// 曾經的問題：Inter 由 next/font/google 在建置時下載、自託管成 .woff2 送給每位訪客，聲明檔卻只看 package-lock.json，
// 沒有 Inter 的著作權與 SIL OFL 1.1 全文（OFL 第 2 條要求散布時附上）。建置出來的 .woff2 沒有內嵌授權文字，CSS 也沒有授權註解。
describe("self-hosted fonts in the notices", () => {
  const OFL = readFileSync(join(ROOT, "licenses", "OFL-1.1.txt"), "utf8");
  const inter = FONT_NOTICES.find((font) => font.family === "Inter")!;
  const readOfl = (license: string) => (license === "OFL-1.1" ? OFL : null);

  test("licenses/OFL-1.1.txt is the OFL 1.1 text only, after a line saying where it came from", () => {
    const lines = OFL.replace(/\r\n/g, "\n").split("\n");
    assert.equal(lines[0], "SIL Open Font License 1.1 全文，取自官方發布文字；字型著作權見第三方授權聲明（public/third-party-notices.txt）。");
    const body = licenseBody(OFL)!;
    assert.ok(body.startsWith("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n"), body.slice(0, 80));
    assert.ok(body.endsWith("OTHER DEALINGS IN THE FONT SOFTWARE."), "到 DISCLAIMER 結尾為止");
    for (const part of ["PREAMBLE", "DEFINITIONS", "PERMISSION & CONDITIONS", "TERMINATION", "DISCLAIMER"]) assert.ok(body.includes(`\n${part}\n`), part);
    // 只有 OFL 本文：來源檔（fontTools 的 LICENSE.external）裡其他字型的著作權與其他授權都沒有帶進來——整個檔案都沒有，不只標記之間
    assert.doesNotMatch(OFL, /Iosevka|Elsevier|Copyright \(c\)|=====/);
    assert.equal(OFL.match(/SIL OPEN FONT LICENSE/g)?.length, 1);
    // 整個檔案就是：兩行出處說明、一個空行、開始標記、本文、結束標記（檔尾的空行不算）
    const trimmed = lines.slice(0, lines.length - (lines[lines.length - 1] === "" ? 1 : 0));
    assert.equal(trimmed[2], "");
    assert.equal(trimmed[3], LICENSE_TEXT_BEGIN);
    assert.equal(trimmed[trimmed.length - 1], LICENSE_TEXT_END);
    assert.equal(trimmed.slice(4, -1).join("\n"), body);
  });

  test("licenses/ is kept in git and is not served as a site file", () => {
    const ignored = readFileSync(join(ROOT, ".gitignore"), "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    for (const pattern of ignored) assert.doesNotMatch(pattern, /^\/?licenses\b|^\*\.txt$|^\*$/, `.gitignore 的 ${pattern} 會把 licenses/ 擋在版控外`);
    // 網站只送 public/ 與建置產物；全文透過 public/third-party-notices.txt 公開
    assert.ok(!readdirSync(join(ROOT, "public")).includes("licenses"));
  });

  // 曾經的問題：licenseBody 一律丟掉第一個空行之前的文字。放進沒有出處說明、直接是官方原文的授權檔時，
  // 授權的標題與版本行被截掉，聲明檔與檢查用的是同一份截過的文字，檢查照樣通過。現在只取兩行標記之間的文字。
  test("licenseBody takes exactly the text between the markers, whatever comes before it", () => {
    const body = "SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n\nPREAMBLE\nThe goals…\n\nDISCLAIMER\nNo warranty.";
    const wrapped = (before: string, after = "") => `${before}${LICENSE_TEXT_BEGIN}\n${body}\n${LICENSE_TEXT_END}\n${after}`;
    // 前面有好幾段文字（有空行、甚至提到授權名稱），後面也有文字
    const preface = "出處說明第一行\n\n第二段：本檔是 SIL OPEN FONT LICENSE 的全文。\n\n";
    assert.equal(licenseBody(wrapped(preface, "\n檔尾說明\n")), body);
    // 前面什麼都沒有
    assert.equal(licenseBody(wrapped("")), body, "沒有說明時也不能截掉標題");
    // 本文前後的空行不算本文；Windows 換行、檔頭 BOM、標記行尾的空白都照樣認得
    assert.equal(licenseBody(`${LICENSE_TEXT_BEGIN}\n\n\n${body}\n\n${LICENSE_TEXT_END}`), body);
    assert.equal(licenseBody(`\uFEFF${wrapped(preface)}`.replace(/\n/g, "\r\n")), body);
    assert.equal(licenseBody(`${LICENSE_TEXT_BEGIN}  \n${body}\n${LICENSE_TEXT_END}\t`), body);
    // 沒有標記、只有一個、順序相反、重複、或標記不是獨占一行：不猜，回傳 null
    assert.equal(licenseBody(body), null);
    assert.equal(licenseBody(`${LICENSE_TEXT_BEGIN}\n${body}`), null);
    assert.equal(licenseBody(`${LICENSE_TEXT_END}\n${body}\n${LICENSE_TEXT_BEGIN}`), null);
    assert.equal(licenseBody(wrapped(wrapped(""))), null);
    assert.equal(licenseBody(`見 ${LICENSE_TEXT_BEGIN}\n${body}\n${LICENSE_TEXT_END}`), null);
    assert.equal(licenseBody(`${LICENSE_TEXT_BEGIN}\n\n${LICENSE_TEXT_END}`), null, "標記之間沒有本文");
    // repo 裡的 OFL 檔：標記各一次
    assert.equal(OFL.split(/\r?\n/).filter((line) => line === LICENSE_TEXT_BEGIN).length, 1);
    assert.equal(OFL.split(/\r?\n/).filter((line) => line === LICENSE_TEXT_END).length, 1);
  });

  // 曾經的問題：用沒有錨定行首的 indexOf 找標題，下一段的開頭要剛好是 80 個「-」加標題。分隔線少畫時兩段併在一起，
  // 前一種字型可以借到後一種字型的授權全文而通過。現在標題要整行相符，段落到下一個「套件：」或「字型：」標題行為止。
  test("font sections are found by whole heading lines and end at the next heading, with or without a divider", () => {
    const fontA = { ...inter, family: "Alpha", copyright: "Copyright Alpha Authors" };
    const fontB = { ...inter, family: "Beta", copyright: "Copyright Beta Authors" };
    const fonts = [fontA, fontB];
    const body = licenseBody(OFL)!;
    const section = (font: typeof inter, withLicense: boolean) =>
      `${fontNoticeHeading(font)}\n授權：OFL-1.1\n\n${font.copyright}\n\n${withLicense ? body : "（全文略）"}\n`;
    // Alpha 沒有附全文，緊接著（沒有分隔線）是有全文的 Beta：Alpha 不能借到 Beta 的全文
    const noDivider = `${section(fontA, false)}${section(fontB, true)}`;
    assert.deepEqual(fontNoticeProblems(noDivider, ["Alpha", "Beta"], readOfl, fonts), ["public/third-party-notices.txt 的 Alpha 沒有附 OFL-1.1 授權全文"]);
    // 兩段都有全文時，有沒有分隔線都通過
    const both = `${section(fontA, true)}${section(fontB, true)}`;
    assert.deepEqual(fontNoticeProblems(both, ["Alpha", "Beta"], readOfl, fonts), []);
    assert.deepEqual(fontNoticeProblems(both.replace(/\n授權：/g, `\n${"-".repeat(10)}\n授權：`), ["Alpha", "Beta"], readOfl, fonts), []);
    // 標題不在行首（夾在句子裡）不算列出來
    const inline = `說明：下面不會列「${fontNoticeHeading(fontA)}」\n${fontA.copyright}\n${body}\n`;
    assert.deepEqual(fontNoticeProblems(inline, ["Alpha"], readOfl, fonts), ["public/third-party-notices.txt 沒有列到字型：Alpha"]);
    // 同一種字型列兩次
    assert.match(fontNoticeProblems(`${section(fontA, true)}${section(fontA, true)}`, ["Alpha"], readOfl, fonts).join(), /Alpha 列了 2 次/);
    // 授權檔沒有標記：說清楚要怎麼改，不會用截過的文字比對
    assert.match(fontNoticeProblems(both, ["Alpha"], () => body, fonts).join(), /要用「----- BEGIN LICENSE TEXT -----」與「----- END LICENSE TEXT -----」/);
    // 檔頭有 BOM 時，第一行的標題也認得
    assert.deepEqual(fontNoticeProblems(`\uFEFF${both}`, ["Alpha", "Beta"], readOfl, fonts), []);
  });

  test("findGoogleFonts lists the next/font/google families the site imports", () => {
    assert.deepEqual(findGoogleFonts(ROOT), ["Inter"]);
    const dir = mkdtempSync(join(tmpdir(), "lifescope-fonts-"));
    try {
      mkdirSync(join(dir, "app"));
      mkdirSync(join(dir, "tests"));
      writeFileSync(join(dir, "app", "layout.tsx"), 'import { Inter, Noto_Sans_TC as Noto } from "next/font/google";\n');
      writeFileSync(join(dir, "app", "other.tsx"), "import {\n  Inter,\n  Roboto_Mono,\n} from 'next/font/google';\n");
      writeFileSync(join(dir, "app", "local.tsx"), 'import localFont from "next/font/local";\n');
      writeFileSync(join(dir, "tests", "x.test.ts"), 'import { Lora } from "next/font/google";\n');
      assert.deepEqual(findGoogleFonts(dir), ["Inter", "Noto Sans TC", "Roboto Mono"], "tests/ 不會隨網站送出，不算");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the font section has its own heading, the font's copyright and the full license text", () => {
    const text = renderNotices([], () => ({ license: [], notice: [], manifest: {} }), [{ font: inter, licenseText: OFL }]);
    assert.equal(fontNoticeHeading(inter), "字型：Inter（next/font/google 自託管）");
    assert.match(text, /\n字型：Inter（next\/font\/google 自託管）\n授權：OFL-1\.1\n網址：https:\/\/github\.com\/rsms\/inter\n/);
    assert.ok(text.includes(`${inter.copyright}\n\n${licenseBody(OFL)}`));
    assert.ok(!text.includes("逐字複製自"), "授權檔開頭說明出處的那幾行不放進聲明檔");
    assert.match(text, /共 0 個套件、1 種字型/);
    assert.deepEqual(noticesProblems(text, []), { missing: [], extra: [] }, "「字型：」不會被當成 npm 套件");
    assert.deepEqual(fontNoticeProblems(text, ["Inter"], readOfl), []);
  });

  test("fontNoticeProblems reports a missing font, copyright or license text, and fonts no longer used", () => {
    const complete = renderNotices([], () => ({ license: [], notice: [], manifest: {} }), [{ font: inter, licenseText: OFL }]);
    assert.deepEqual(fontNoticeProblems("", ["Inter"], readOfl), ["public/third-party-notices.txt 沒有列到字型：Inter"]);
    assert.match(fontNoticeProblems(complete.replace(inter.copyright, ""), ["Inter"], readOfl).join(), /沒有著作權聲明/);
    assert.match(fontNoticeProblems(complete.replace("PREAMBLE", "PREAMBL"), ["Inter"], readOfl).join(), /沒有附 OFL-1\.1 授權全文/);
    assert.match(fontNoticeProblems(complete, ["Inter"], () => null).join(), /找不到 OFL-1\.1 的授權全文（licenses\/OFL-1\.1\.txt）/);
    assert.deepEqual(fontNoticeProblems(complete, [], readOfl), ["public/third-party-notices.txt 列了已經不用的字型：Inter"]);
    assert.match(fontNoticeProblems(complete, ["Inter", "Lora"], readOfl).join(), /字型 Lora（next\/font\/google），scripts\/check-licenses\.mjs 的 FONT_NOTICES 沒有它/);
    // Windows 上換成 CRLF 照樣認得
    assert.deepEqual(fontNoticeProblems(complete.replace(/\n/g, "\r\n"), ["Inter"], readOfl), []);
  });

  test("the copyright line matches the font files the build serves", () => {
    // .next/static/media/*.woff2 的 name 表 ID 0（2026-12 用 Inter 4.001 解出來）。改了這一行要重新從字型檔確認，不能憑記憶
    assert.equal(inter.copyright, "Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)");
    assert.equal(inter.license, "OFL-1.1");
    assert.equal(readLicenseText("OFL-1.1", ROOT), OFL);
    assert.equal(readLicenseText("no-such-license", ROOT), null);
  });

  test("the committed notices file has every self-hosted font with its copyright and full license", () => {
    const text = readFileSync(join(ROOT, "public", "third-party-notices.txt"), "utf8");
    assert.deepEqual(fontNoticeProblems(text, findGoogleFonts(ROOT), (license) => readLicenseText(license, ROOT)), [], "執行 npm run notices 重新產生");
  });

  test("the check fails when a self-hosted font is missing from the notices", () => {
    const root = tempRepo("lifescope-license-fonts-");
    try {
      root.lock({ "node_modules/chart.js": { version: "4.6.2", license: "MIT" } });
      root.write("app/layout.tsx", 'import { Inter } from "next/font/google";\n');
      root.write("licenses/OFL-1.1.txt", OFL);
      root.notices("套件：chart.js@4.6.2\n");
      const missing = root.run();
      assert.equal(missing.status, 1, missing.stdout + missing.stderr);
      assert.match(missing.stderr, /沒有列到字型：Inter/);

      root.notices(`套件：chart.js@4.6.2\n\n${"-".repeat(80)}\n${fontNoticeHeading(inter)}\n${inter.copyright}\n\n${licenseBody(OFL)}\n`);
      const ok = root.run();
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
      assert.match(ok.stdout, /附上了自託管字型（Inter）的著作權與授權全文/);
    } finally {
      root.remove();
    }
  });
});
