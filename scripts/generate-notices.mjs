#!/usr/bin/env node
// 產生 public/third-party-notices.txt：網站正式相依的開源套件，以及它們的著作權聲明與授權全文。
// 執行：npm run notices（升版本、加套件以後要重新產生，再一起 commit；npm run check:licenses 會檢查有沒有漏）。
// 不需要安裝任何套件，只用 Node 內建模組。
//
// 為什麼要有這個檔案：MIT、BSD、Apache 這類授權都要求散布時附上著作權聲明與授權條文。網站每次都把這些套件的程式
// 送給訪客，但正式建置會把套件註解裡的聲明拿掉，所以集中寫在這裡，頁尾「第三方套件授權」連過來。
// 要列哪些套件由 scripts/check-licenses.mjs 的 noticePackages() 決定（只看 package-lock.json），
// 授權全文讀 node_modules 裡各套件自己附的 LICENSE／NOTICE 檔。
// 套件之後是自託管的字型（next/font/google，不在 package-lock.json）：用到哪些字型由 findGoogleFonts() 掃原始碼決定，
// 著作權寫在 check-licenses.mjs 的 FONT_NOTICES，授權全文讀 repo 的 licenses/（例如 licenses/OFL-1.1.txt）。

import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FONT_NOTICES,
  LICENSE_TEXT_BEGIN,
  LICENSE_TEXT_END,
  LICENSE_TEXT_FILES,
  NOTICES_FILE,
  findGoogleFonts,
  fontNoticeHeading,
  licenseBody,
  noticeHeading,
  noticePackages,
  readLicenseText,
} from "./check-licenses.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SCRIPT_PATH), "..");

const RULE = "-".repeat(80);
const LICENSE_FILE = /^(?:licen[sc]e|copying)(?:[.-].*)?$/i;
const NOTICE_FILE = /^notice(?:\..*)?$/i;

function readText(file) {
  return readFileSync(file, "utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
}

/**
 * 讀一個套件資料夾裡的授權檔（LICENSE、LICENCE、COPYING 開頭）與 NOTICE 檔（Apache-2.0 要求一起附上）。
 * @param {string} dir 套件資料夾
 * @returns {{ license: string[], notice: string[], manifest: Record<string, unknown> }}
 */
export function readPackageTexts(dir) {
  const result = { license: [], notice: [], manifest: {} };
  if (!existsSync(dir)) return result;
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  for (const name of files) {
    if (LICENSE_FILE.test(name)) result.license.push(readText(join(dir, name)));
    else if (NOTICE_FILE.test(name)) result.notice.push(readText(join(dir, name)));
  }
  const manifestPath = join(dir, "package.json");
  if (existsSync(manifestPath)) {
    try {
      result.manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch {
      // package.json 讀不懂：只少了網址，授權全文照樣附
    }
  }
  return result;
}

function homepageOf(manifest) {
  if (typeof manifest.homepage === "string") return manifest.homepage;
  const repo = manifest.repository;
  const url = typeof repo === "string" ? repo : repo && typeof repo === "object" && typeof repo.url === "string" ? repo.url : "";
  // npm 的簡寫：「user/repo」「github:user/repo」是 GitHub 的專案
  const shorthand = url.match(/^(?:github:)?([\w.-]+\/[\w.-]+)$/);
  if (shorthand) return `https://github.com/${shorthand[1]}`;
  return url.replace(/^git\+/, "");
}

function authorOf(manifest) {
  const author = manifest.author;
  if (typeof author === "string") return author;
  if (author && typeof author === "object" && typeof author.name === "string") return author.name;
  return "";
}

/**
 * 組出整份聲明檔。
 * @param {{ name: string, version: string, license: string, lockPath: string }[]} packages noticePackages() 的結果
 * @param {(lockPath: string) => ReturnType<typeof readPackageTexts>} readTexts 讀某個套件的授權檔
 * @param {{ font: (typeof FONT_NOTICES)[number], licenseText: string }[]} [fonts] 自託管的字型與它的授權全文（licenses/ 裡的檔案）
 * @returns {string}
 */
export function renderNotices(packages, readTexts, fonts = []) {
  const lines = [
    "LifeScope 使用的第三方開源套件、字型與授權聲明",
    "",
    "本網站的程式與字型包含下面這些開源套件與字型。依照各自授權的要求，這裡附上它們的著作權聲明與授權條文。",
    "LifeScope 本身的原始碼採 PolyForm Noncommercial 授權（見 GitHub 原始碼的 LICENSE 檔）。",
    "",
    `本檔由 scripts/generate-notices.mjs 依 package-lock.json 與網站用到的字型產生（npm run notices），請不要手動修改。共 ${packages.length} 個套件${fonts.length > 0 ? `、${fonts.length} 種字型` : ""}。`,
  ];
  for (const pkg of packages) {
    const texts = readTexts(pkg.lockPath);
    const homepage = homepageOf(texts.manifest);
    lines.push("", RULE, noticeHeading(pkg), `授權：${pkg.license || "（package.json 沒寫）"}`);
    if (homepage) lines.push(`網址：${homepage}`);
    lines.push(RULE, "");
    if (texts.license.length > 0) {
      lines.push(texts.license.join(`\n\n${"- ".repeat(20).trim()}\n\n`));
    } else {
      // 套件本身沒有附授權檔（例如 @next/env、client-only）：照實寫出 package.json 標示的授權與作者，不自己編造著作權人
      const author = authorOf(texts.manifest);
      lines.push(`這個套件沒有附授權全文。package.json 標示的授權是 ${pkg.license || "（沒寫）"}${author ? `，作者是 ${author}` : ""}。`);
    }
    if (texts.notice.length > 0) lines.push("", "NOTICE：", "", texts.notice.join("\n\n"));
  }
  // 自託管的字型：標題用「字型：」開頭（不是「套件：」），check-licenses 的 noticesProblems 只比對 npm 套件
  for (const { font, licenseText } of fonts) {
    lines.push("", RULE, fontNoticeHeading(font), `授權：${font.license}`, `網址：${font.homepage}`, RULE, "");
    const body = licenseBody(licenseText);
    if (body === null) throw new Error(`${font.license} 的授權檔沒有用 ${LICENSE_TEXT_BEGIN}／${LICENSE_TEXT_END} 把本文包起來`);
    lines.push(font.copyright, "", body);
  }
  // 開頭加 BOM：靜態檔沒有標明編碼時，瀏覽器也會用 UTF-8 顯示中文
  return `﻿${lines.join("\n")}\n`;
}

function main() {
  const lockfile = join(ROOT, "package-lock.json");
  if (!existsSync(lockfile)) {
    console.error("找不到 package-lock.json。");
    process.exitCode = 1;
    return;
  }
  const packages = noticePackages(JSON.parse(readFileSync(lockfile, "utf8")).packages);
  const missingDirs = packages.filter((pkg) => !existsSync(join(ROOT, pkg.lockPath)));
  if (missingDirs.length > 0) {
    console.error(`這些套件沒有安裝，讀不到授權全文：${missingDirs.map((pkg) => `${pkg.name}@${pkg.version}`).join("、")}`);
    console.error("請先執行 npm ci --ignore-scripts 再產生。");
    process.exitCode = 1;
    return;
  }
  const fonts = [];
  for (const family of findGoogleFonts(ROOT)) {
    const font = FONT_NOTICES.find((item) => item.family === family);
    if (!font) {
      console.error(`原始碼用到字型 ${family}（next/font/google），請先在 scripts/check-licenses.mjs 的 FONT_NOTICES 寫上它的著作權與授權。`);
      process.exitCode = 1;
      return;
    }
    const licenseText = readLicenseText(font.license, ROOT);
    if (licenseText === null) {
      console.error(`找不到 ${font.license} 的授權全文（${LICENSE_TEXT_FILES[font.license] ?? "LICENSE_TEXT_FILES 沒有這個授權"}）。`);
      process.exitCode = 1;
      return;
    }
    if (licenseBody(licenseText) === null) {
      console.error(`${LICENSE_TEXT_FILES[font.license]} 要用「${LICENSE_TEXT_BEGIN}」與「${LICENSE_TEXT_END}」兩行（各一次）把授權本文包起來。`);
      process.exitCode = 1;
      return;
    }
    fonts.push({ font, licenseText });
  }
  const text = renderNotices(packages, (lockPath) => readPackageTexts(join(ROOT, lockPath)), fonts);
  writeFileSync(join(ROOT, NOTICES_FILE), text);
  console.log(`已產生 ${NOTICES_FILE}：${packages.length} 個套件、${fonts.length} 種字型。`);
}

// 直接執行才產生檔案；被測試檔 import 時只提供上面 export 的函式。
function isRunDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SCRIPT_PATH);
  } catch {
    return false;
  }
}

if (isRunDirectly()) main();
