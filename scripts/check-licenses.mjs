#!/usr/bin/env node
// 授權政策檢查：逐一讀 node_modules 裡每個套件的 package.json，授權不在允許清單就失敗（exit 1）。
// 執行：npm run check:licenses（CI 也會跑）。不需要安裝任何套件，只用 Node 內建模組。
//
// 政策來源：Scope 免費小工具的「授權與供應鏈政策」。
// - 允許：下方 ALLOWED。SPDX 的 OR 只要有一個選項被允許就算通過；AND 要每一項都被允許。
// - 有條件允許：下方 CONDITIONAL，每一項都寫明理由與條件，條件不成立就失敗。
// - 例外條款（WITH）：只接受下方 ALLOWED_EXCEPTIONS 裡「只多給權利」的例外，而且主授權本身也要被允許。
//   其他例外（例如 Commons-Clause、LicenseRef-* 自訂條款）可能是加限制，一律失敗。
// - 其他（GPL、AGPL、SSPL、NC、授權不明或沒寫）一律失敗。
// - 不採用：下方 EXCLUDED_PACKAGES，授權沒問題但不符合開源選用條件的套件，裝了就失敗。
// - 授權聲明：public/third-party-notices.txt 要列出每一個正式相依的「名稱@版本」（見下方 noticePackages），少了就失敗。
//
// 檢查範圍分兩段：
// 1. 這台電腦上實際安裝的套件（含 @scope 套件與巢狀 node_modules），讀它們自己的 package.json。
// 2. package-lock.json 裡有、但這台電腦沒裝的套件（其他作業系統才會裝的預編譯檔，例如 Linux 版的
//    sharp 與 lightningcss），改讀 lockfile 記錄的 license 欄位。這樣在 Windows 跑的結果和 CI（Linux）一致。

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SCRIPT_PATH), "..");
const NODE_MODULES = join(ROOT, "node_modules");
const LOCKFILE = join(ROOT, "package-lock.json");

// 允許的授權（SPDX 識別碼，比對時不分大小寫）。
const ALLOWED = [
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "CC0-1.0",
  "Unlicense",
  "BlueOak-1.0.0",
  "Python-2.0",
  "PSF-2.0",
  "MIT-CMU",
  "HPND",
];

// 允許的例外條款（SPDX exception 識別碼，比對時不分大小寫）。
// 只放「只多給權利、不加任何限制」的例外。要新增前，先讀過條款全文確認這一點；
// Commons-Clause 這類名字像例外、實際上是禁止販售的限制條款，不能放進來。
const ALLOWED_EXCEPTIONS = [
  "LLVM-exception", // Apache-2.0 的例外：編譯產物不必附授權聲明
];

// 有條件允許：只有符合 match 的套件，才額外接受 extraLicenses 裡的授權。
// devOnly：lockfile 必須標成 dev（只在開發／建置時安裝，正式環境 npm ci --omit=dev 不會裝）。
// condition：額外的檢查，回傳 null 代表成立，回傳字串代表不成立的原因。
const CONDITIONAL = [
  {
    label: "caniuse-lite",
    match: (name) => name === "caniuse-lite",
    extraLicenses: ["CC-BY-4.0"],
    reason:
      "瀏覽器支援度的資料表，不是程式碼。CC-BY-4.0 只要求標示出處，套件內已附授權全文。next 與 browserslist 在建置時用它判斷要支援哪些瀏覽器。",
  },
  {
    label: "axe-core",
    match: (name) => name === "axe-core",
    extraLicenses: ["MPL-2.0"],
    devOnly: true,
    reason:
      "eslint-plugin-jsx-a11y 用的無障礙檢查引擎，只在開發時跑 lint。未修改，不會打包進網站。",
  },
  {
    label: "lightningcss*",
    match: (name) => name === "lightningcss" || name.startsWith("lightningcss-"),
    extraLicenses: ["MPL-2.0"],
    devOnly: true,
    reason:
      "Tailwind CSS 建置時用的 CSS 轉換工具（含各平台預編譯檔）。未修改；網站只帶它產出的 CSS，不帶它的程式。",
  },
  {
    label: "@img/sharp-*",
    match: (name) => name.startsWith("@img/sharp-"),
    extraLicenses: ["LGPL-3.0-or-later"],
    condition: appDoesNotUseNextImage,
    reason:
      "sharp 的預編譯檔，其中 libvips 是 LGPL-3.0。它是 next 的選用相依，只有 next/image 的圖片最佳化會用到。" +
      "本專案沒有用 next/image，也沒有直接引用 sharp（本腳本每次都會掃描原始碼確認）；OG 圖用的是 next/og，不經過 sharp。" +
      "在 Vercel 建置時，Next.js 會把圖片最佳化程式與 sharp、libvips 排除在函式打包之外" +
      "（node_modules/next/dist/build/collect-build-traces.js）。若改成自架（next start 或 standalone），要重新評估。",
  },
];

// 不採用的套件：授權本身沒問題，但不符合本專案的開源選用條件（維護來源）。
// 不管是直接相依還是被別的套件帶進來，名稱相符就失敗。
// 2026-12：圖表從 Recharts 換成 Chart.js（MIT），這條防止之後又被裝回來。
// 排除的理由是維護來源，不是套件名稱，所以同一批維護者的 @recharts/ 套件也算（例如 @recharts/devtools，
// 2026-12 查 npm：維護者和 recharts 完全相同；它把 recharts 列為選用的 peer 相依，單獨裝它不會把 recharts 帶進 lockfile）。
export const EXCLUDED_PACKAGES = [
  {
    label: "recharts*、@recharts/*",
    match: (name) => name === "recharts" || name.startsWith("recharts-") || name.startsWith("@recharts/"),
    reason: "不符合本專案的開源選用條件（維護來源），圖表已改用 Chart.js（2026-12）",
  },
];

/**
 * @param {string} name 套件名稱
 * @returns {string | null} 不採用的理由；可以用就回傳 null
 */
export function excludedReason(name) {
  const rule = EXCLUDED_PACKAGES.find((item) => item.match(name));
  return rule === undefined ? null : rule.reason;
}

// ---------------------------------------------------------------------------
// 第三方授權聲明（public/third-party-notices.txt，頁尾「第三方套件授權」連過去）。
// MIT、BSD、Apache 這類授權都要求散布時附上著作權聲明與授權條文。網站每次都把這些套件的程式送給訪客，
// 但正式建置會把套件註解裡的聲明拿掉（2026-12 查 .next/static/chunks：Chart.js、@kurkle/color 開頭的
// /*! … Released under the MIT License */ 都不見了，React、Next 也一樣），所以把授權全文集中在這個檔案。
// 檔案由 scripts/generate-notices.mjs 產生（npm run notices）；這裡檢查它有沒有漏掉或留著舊版本，
// 之後升版本、加套件忘了重新產生，檢查就會失敗。

export const NOTICES_FILE = "public/third-party-notices.txt";

/**
 * 只在開發／建置時安裝（lockfile 標成 dev），但建置產物裡有它的內容、會送到訪客瀏覽器的套件。這些也要列進聲明檔。
 * 曾經的問題：聲明檔只列正式相依，漏了 tailwindcss。它的 preflight.css（「*, ::after, ::before { box-sizing: border-box;
 * margin: 0; … }」等整段重設樣式）與 theme.css 原樣併進網站的 CSS（2026-12 查 .next/static/chunks/*.css），
 * 檔頭的「tailwindcss … MIT License」註解卻在正式建置時被拿掉。
 * 加新的建置工具時要想一下：它只是在建置時跑（例如 eslint、typescript、@tailwindcss/postcss 這個外掛本身），
 * 還是會把自己的程式或樣式放進建置產物？後者要加到這裡。
 */
export const SHIPPED_DEV_PACKAGES = [
  {
    name: "tailwindcss",
    reason: "preflight.css、theme.css 原樣併進網站的 CSS，送到瀏覽器（MIT）",
  },
];

/**
 * 聲明要列的套件：
 * 1. lockfile 裡正式環境一定會裝的套件（不是 dev、不是 optional、不是 devOptional）；
 * 2. 上面 SHIPPED_DEV_PACKAGES 列的開發套件（建置產物會送到瀏覽器）。
 * 同名同版本只列一次。選用的相依（next 的各平台 SWC 編譯器、sharp 與 libvips）只在建置或圖片最佳化時用，不會送到訪客的瀏覽器
 * （sharp 的條件見上面的 CONDITIONAL），不列。只看 lockfile，所以 Windows 和 CI（Linux）算出來一樣。
 * @param {Record<string, any> | null | undefined} lockPackages package-lock.json 的 packages 欄位
 * @returns {{ name: string, version: string, license: string, lockPath: string }[]}
 */
export function noticePackages(lockPackages) {
  const shippedDev = new Set(SHIPPED_DEV_PACKAGES.map((item) => item.name));
  const byId = new Map();
  for (const [lockPath, entry] of Object.entries(lockPackages ?? {})) {
    if (lockPath === "" || !lockPath.includes("node_modules/")) continue;
    if (!entry || entry.link === true) continue;
    const name = typeof entry.name === "string" ? entry.name : nameFromLockPath(lockPath);
    const production = entry.dev !== true && entry.optional !== true && entry.devOptional !== true;
    if (!production && !shippedDev.has(name)) continue;
    const version = typeof entry.version === "string" ? entry.version : "?";
    const id = `${name}@${version}`;
    if (!byId.has(id)) byId.set(id, { name, version, license: licenseOf(entry), lockPath });
  }
  return [...byId.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.version < b.version ? -1 : 1));
}

// ---------------------------------------------------------------------------
// 字型：不是 npm 套件，但網站會送出去。next/font/google 在建置時下載字型、自託管成 .woff2，用 @font-face 送給每位訪客。
// SIL OFL 1.1 第 2 條：散布字型時要附上著作權聲明與授權全文。
// 曾經的問題：聲明檔只看 package-lock.json，Inter 不在裡面，網站送出字型卻沒有附它的著作權與 OFL（2026-12 查：
// 建置出來的 .woff2 沒有內嵌授權文字，name 表只有著作權與授權網址；CSS 也沒有授權註解）。
// 著作權那一行照字型檔本身的 name 表（ID 0）抄，不憑記憶。

/** 授權全文放在 repo 的 licenses/（不在 public/，不會另外成為網站的檔案；聲明檔會附上全文） */
export const LICENSE_TEXT_FILES = {
  "OFL-1.1": "licenses/OFL-1.1.txt",
};

export const FONT_NOTICES = [
  {
    family: "Inter",
    loader: "next/font/google",
    // .next/static/media/*.woff2 的 name 表 ID 0（Inter 4.001）
    copyright: "Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)",
    license: "OFL-1.1",
    homepage: "https://github.com/rsms/inter",
  },
];

/** 讀 licenses/ 裡的授權檔（repo 根目錄算起）；沒有這個授權或檔案不存在時回傳 null */
export function readLicenseText(license, rootDir = ROOT) {
  const file = LICENSE_TEXT_FILES[license];
  if (!file || !existsSync(join(rootDir, file))) return null;
  return readFileSync(join(rootDir, file), "utf8");
}

/** 聲明檔裡每種字型開頭的那一行：「字型：Inter（next/font/google 自託管）」。不用「套件：」開頭，noticesProblems 才不會當成 npm 套件。 */
export function fontNoticeHeading(font) {
  return `字型：${font.family}（${font.loader} 自託管）`;
}

/** licenses/ 裡的授權檔用這兩行把授權本文包起來；標記以外的文字（說明出處等）不會進聲明檔 */
export const LICENSE_TEXT_BEGIN = "----- BEGIN LICENSE TEXT -----";
export const LICENSE_TEXT_END = "----- END LICENSE TEXT -----";

/** 去掉開頭的 BOM，換行統一成 \n */
function normalizeText(text) {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

/**
 * licenses/ 裡的授權檔：回傳兩行標記（LICENSE_TEXT_BEGIN、LICENSE_TEXT_END，各自獨占一行）之間的授權本文，
 * 換行統一成 \n、去掉本文前後的空行。沒有標記、標記不只一組或順序不對時回傳 null（呼叫的地方當成錯誤，不會悄悄截掉內容）。
 * 曾經的問題：一律丟掉第一個空行之前的文字（當成說明出處的那幾行）。之後放進沒有說明、直接是官方原文的授權檔時，
 * 授權的標題與版本行會被截掉，產生聲明檔和檢查聲明檔用的是同一份截過的文字，檢查照樣通過。
 * @param {string} fileText
 * @returns {string | null}
 */
export function licenseBody(fileText) {
  const lines = normalizeText(fileText).split("\n").map((line) => line.trimEnd());
  const begins = lines.flatMap((line, i) => (line === LICENSE_TEXT_BEGIN ? [i] : []));
  const ends = lines.flatMap((line, i) => (line === LICENSE_TEXT_END ? [i] : []));
  if (begins.length !== 1 || ends.length !== 1 || ends[0] <= begins[0]) return null;
  const body = lines.slice(begins[0] + 1, ends[0]).join("\n").replace(/^\n+|\n+$/g, "");
  return body === "" ? null : body;
}

/** 聲明檔裡每一段的標題行：套件（「套件：chart.js@4.6.2」）或字型（「字型：Inter（…）」），一定在行首 */
const NOTICE_HEADING = /^(?:套件|字型)：/;

/**
 * 比對聲明檔與原始碼用到的字型。每種字型的段落從它的標題行（整行相符）開始，到下一個「套件：」或「字型：」標題行之前為止，
 * 不靠分隔線的長度切段：分隔線少畫或畫錯，前後兩段也不會併在一起，某種字型不會借到下一段的授權全文。
 * @param {string} text 聲明檔內容
 * @param {string[]} families 原始碼用到的字型（findGoogleFonts 的結果）
 * @param {(license: string) => string | null} readLicenseText 讀 licenses/ 裡的授權檔；讀不到回傳 null
 * @param {ReadonlyArray<(typeof FONT_NOTICES)[number]>} [fonts] 字型的著作權與授權（預設 FONT_NOTICES；測試可以換）
 * @returns {string[]} 問題；空陣列代表沒有問題
 */
export function fontNoticeProblems(text, families, readLicenseText, fonts = FONT_NOTICES) {
  const lines = normalizeText(text).split("\n");
  const squash = (s) => s.replace(/\s+/g, " ").trim();
  const problems = [];
  for (const family of families) {
    const font = fonts.find((item) => item.family === family);
    if (!font) {
      problems.push(`原始碼用到字型 ${family}（next/font/google），scripts/check-licenses.mjs 的 FONT_NOTICES 沒有它的著作權與授權`);
      continue;
    }
    const heading = fontNoticeHeading(font);
    const starts = lines.flatMap((line, i) => (line.trimEnd() === heading ? [i] : []));
    if (starts.length === 0) {
      problems.push(`${NOTICES_FILE} 沒有列到字型：${family}`);
      continue;
    }
    if (starts.length > 1) problems.push(`${NOTICES_FILE} 的字型 ${family} 列了 ${starts.length} 次`);
    const next = lines.findIndex((line, i) => i > starts[0] && NOTICE_HEADING.test(line));
    const section = lines.slice(starts[0] + 1, next < 0 ? lines.length : next).join("\n");
    if (!section.includes(font.copyright)) problems.push(`${NOTICES_FILE} 的 ${family} 沒有著作權聲明「${font.copyright}」`);
    const licenseText = readLicenseText(font.license);
    const body = licenseText === null ? null : licenseBody(licenseText);
    const file = LICENSE_TEXT_FILES[font.license] ?? "LICENSE_TEXT_FILES 沒有這個授權";
    if (licenseText === null) {
      problems.push(`找不到 ${font.license} 的授權全文（${file}）`);
    } else if (body === null) {
      problems.push(`${file} 要用「${LICENSE_TEXT_BEGIN}」與「${LICENSE_TEXT_END}」兩行（各一次）把授權本文包起來`);
    } else if (!squash(section).includes(squash(body))) {
      problems.push(`${NOTICES_FILE} 的 ${family} 沒有附 ${font.license} 授權全文`);
    }
  }
  for (const line of lines) {
    const m = line.match(/^字型：([^（]+)（/);
    if (m && !families.includes(m[1])) problems.push(`${NOTICES_FILE} 列了已經不用的字型：${m[1]}`);
  }
  return problems;
}

/** 聲明檔裡每個套件開頭的那一行：「套件：chart.js@4.6.2」 */
export function noticeHeading(pkg) {
  return `套件：${pkg.name}@${pkg.version}`;
}

/**
 * 比對聲明檔與應該列的套件。
 * @param {string} text 聲明檔內容
 * @param {{ name: string, version: string }[]} packages noticePackages() 的結果
 * @returns {{ missing: string[], extra: string[] }} missing：沒列到的「名稱@版本」；extra：檔案裡有、但已經不用的
 */
export function noticesProblems(text, packages) {
  const listed = new Set([...normalizeText(text).matchAll(/^套件：(\S+)/gm)].map((m) => m[1]));
  const expected = new Set(packages.map((pkg) => `${pkg.name}@${pkg.version}`));
  return {
    missing: [...expected].filter((id) => !listed.has(id)).sort(),
    extra: [...listed].filter((id) => !expected.has(id)).sort(),
  };
}

// ---------------------------------------------------------------------------
// SPDX 授權運算式：支援 OR、AND、WITH、括號，以及舊式的「+」（或更新版本）。
// 解析失敗就視為授權不明。

function tokenize(text) {
  const tokens = [];
  const re = /\s*(\(|\)|[^\s()]+)/g;
  let m;
  let consumed = 0;
  while ((m = re.exec(text)) !== null) {
    tokens.push(m[1]);
    consumed = re.lastIndex;
  }
  if (text.slice(consumed).trim() !== "") throw new Error("無法解析");
  return tokens;
}

function parseExpression(text) {
  const tokens = tokenize(text);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (token, op) => typeof token === "string" && token.toUpperCase() === op;

  function parseOr() {
    const terms = [parseAnd()];
    while (isOp(peek(), "OR")) {
      pos += 1;
      terms.push(parseAnd());
    }
    return terms.length === 1 ? terms[0] : { op: "OR", terms };
  }
  function parseAnd() {
    const terms = [parseAtom()];
    while (isOp(peek(), "AND")) {
      pos += 1;
      terms.push(parseAtom());
    }
    return terms.length === 1 ? terms[0] : { op: "AND", terms };
  }
  function parseAtom() {
    const token = peek();
    if (token === undefined) throw new Error("運算式不完整");
    if (token === "(") {
      pos += 1;
      const inner = parseOr();
      if (peek() !== ")") throw new Error("括號沒有關閉");
      pos += 1;
      return inner;
    }
    if (token === ")" || isOp(token, "AND") || isOp(token, "OR") || isOp(token, "WITH")) {
      throw new Error(`這裡不該出現 ${token}`);
    }
    pos += 1;
    const id = token.replace(/\+$/, "");
    // 例外條款（WITH）：SPDX 正式清單裡的例外只多給權利，但 npm 上也有人寫 Commons-Clause、LicenseRef-* 這類加限制的條款。
    // 所以把例外記下來，交給 evaluate() 比對 ALLOWED_EXCEPTIONS。WITH 後面接運算子或括號是格式錯誤，視為授權不明。
    if (isOp(peek(), "WITH")) {
      pos += 1;
      const exception = peek();
      if (
        exception === undefined ||
        exception === "(" ||
        exception === ")" ||
        isOp(exception, "AND") ||
        isOp(exception, "OR") ||
        isOp(exception, "WITH")
      ) {
        throw new Error("WITH 後面缺少例外條款");
      }
      pos += 1;
      return { id, exception };
    }
    return { id };
  }

  const tree = parseOr();
  if (pos !== tokens.length) throw new Error("運算式有多餘的內容");
  return tree;
}

function evaluate(tree, allowedLower) {
  if (tree.id !== undefined) {
    // 例外不在清單裡就不通過，不管主授權是什麼（有條件允許的 extra 也不會放寬例外）
    if (tree.exception !== undefined && !ALLOWED_EXCEPTIONS_LOWER.has(tree.exception.toLowerCase())) return false;
    return allowedLower.has(tree.id.toLowerCase());
  }
  if (tree.op === "OR") return tree.terms.some((term) => evaluate(term, allowedLower));
  return tree.terms.every((term) => evaluate(term, allowedLower));
}

function toLowerSet(list) {
  return new Set(list.map((item) => item.toLowerCase()));
}

const ALLOWED_LOWER = toLowerSet(ALLOWED);
const ALLOWED_EXCEPTIONS_LOWER = toLowerSet(ALLOWED_EXCEPTIONS);

/**
 * @param {string} expression SPDX 授權運算式
 * @param {string[]} [extra] 這個套件額外允許的授權（有條件允許用）
 * @returns {boolean}
 */
export function isAllowed(expression, extra = []) {
  try {
    return evaluate(parseExpression(expression), extra.length === 0 ? ALLOWED_LOWER : toLowerSet([...ALLOWED, ...extra]));
  } catch {
    return false;
  }
}

// package.json 的 license 欄位有幾種寫法：字串、舊式物件 { type }、舊式陣列 licenses。
// 舊式陣列一般代表「任選其一」，所以用 OR 串起來。
/**
 * @param {{ license?: unknown, licenses?: unknown }} manifest package.json 或 lockfile 的一筆資料
 * @returns {string} 授權運算式；沒寫就回傳空字串
 */
export function licenseOf(manifest) {
  const pick = (value) => {
    if (typeof value === "string") return value.trim();
    if (value && typeof value === "object" && typeof value.type === "string") return value.type.trim();
    return "";
  };
  const single = pick(manifest.license);
  if (single !== "") return single;
  if (Array.isArray(manifest.licenses)) {
    const list = manifest.licenses.map(pick).filter((item) => item !== "");
    if (list.length === 1) return list[0];
    if (list.length > 1) return `(${list.join(" OR ")})`;
  }
  const legacy = pick(manifest.licenses);
  return legacy;
}

// ---------------------------------------------------------------------------
// 掃描原始碼：確認網站程式沒有引用 next/image、next/legacy/image 或 sharp。
// 測試（tests/、*.test.*）與工具腳本（scripts/）不會隨網站送出，所以不掃。
// 建置輸出（out/、build/、coverage/）只在 repo 根目錄跳過，和 .gitignore 一致；
// 例如 app/coverage/page.tsx、components/build/ 是網站程式，照樣要掃。

const SOURCE_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".vercel"]);
const SKIP_ROOT_DIRS = new Set(["tests", "scripts", "out", "build", "coverage"]);
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;
// 引號也接受反引號（import(`next/image`)），路徑也接受帶 .js 的寫法（next/image.js 真的存在）。
export const IMAGE_IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["'`](?:next\/(?:legacy\/)?image|sharp)(?:\.js)?(?:\/[^"'`]*)?["'`]/;

/**
 * 掃描 rootDir 底下的原始碼，回傳引用了 next/image 或 sharp 的檔案（相對路徑，用 / 分隔）。
 * @param {string} rootDir repo 根目錄（測試時可傳暫存資料夾）
 * @returns {string[]}
 */
export function findImageImports(rootDir) {
  const hits = [];
  walkSourceFiles(rootDir, (file, source) => {
    if (IMAGE_IMPORT.test(source)) hits.push(toPosix(relative(rootDir, file)));
  });
  return hits.sort();
}

/** 網站的原始碼（跳過 node_modules、建置輸出、tests/、scripts/ 與 *.test.*），每個檔案呼叫一次 visit(路徑, 內容) */
function walkSourceFiles(rootDir, visit) {
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || (dir === rootDir && SKIP_ROOT_DIRS.has(entry.name))) continue;
        walk(join(dir, entry.name));
        continue;
      }
      if (!entry.isFile() || TEST_FILE.test(entry.name)) continue;
      const dot = entry.name.lastIndexOf(".");
      if (dot < 0 || !SOURCE_EXTENSIONS.has(entry.name.slice(dot))) continue;
      const file = join(dir, entry.name);
      visit(file, readFileSync(file, "utf8"));
    }
  };
  walk(rootDir);
}

/** next/font/google 的匯入：import { Inter, Noto_Sans_TC } from "next/font/google" */
const GOOGLE_FONT_IMPORT = /\bimport\s*\{([^}]*)\}\s*from\s*["'`]next\/font\/google(?:\.js)?["'`]/g;

/**
 * 原始碼用到哪些 next/font/google 字型（字型名稱裡的底線換回空白：Noto_Sans_TC → Noto Sans TC），排序後回傳、不重複。
 * 這些字型在建置時被下載、自託管，會送給每位訪客，所以聲明檔要附它們的著作權與授權全文（見 FONT_NOTICES）。
 * @param {string} rootDir repo 根目錄（測試時可傳暫存資料夾）
 * @returns {string[]}
 */
export function findGoogleFonts(rootDir) {
  const families = new Set();
  walkSourceFiles(rootDir, (_file, source) => {
    for (const m of source.matchAll(GOOGLE_FONT_IMPORT)) {
      for (const part of m[1].split(",")) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (/^[A-Z]\w*$/.test(name)) families.add(name.replace(/_/g, " "));
      }
    }
  });
  return [...families].sort();
}

let imageScanCache;

function appDoesNotUseNextImage() {
  if (imageScanCache !== undefined) return imageScanCache;
  const hits = findImageImports(ROOT);
  imageScanCache =
    hits.length === 0
      ? null
      : `原始碼引用了 next/image 或 sharp（${hits.join("、")}），sharp 的 LGPL 部分可能會隨網站送出，需要重新評估。`;
  return imageScanCache;
}

// ---------------------------------------------------------------------------
// 掃描 node_modules。

function toPosix(path) {
  return path.split(sep).join("/");
}

function isDirectory(dirent, fullPath) {
  if (dirent.isDirectory()) return true;
  if (!dirent.isSymbolicLink()) return false;
  try {
    return statSync(fullPath).isDirectory();
  } catch {
    return false;
  }
}

function listPackageDirs(nodeModulesDir, seen, out) {
  let entries;
  try {
    entries = readdirSync(nodeModulesDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    // .bin、.package-lock.json、.cache 之類不是套件
    if (entry.name.startsWith(".")) continue;
    const full = join(nodeModulesDir, entry.name);
    if (!isDirectory(entry, full)) continue;
    if (entry.name.startsWith("@")) {
      for (const scoped of readdirSync(full, { withFileTypes: true })) {
        if (scoped.name.startsWith(".")) continue;
        const scopedFull = join(full, scoped.name);
        if (isDirectory(scoped, scopedFull)) visitPackage(scopedFull, seen, out);
      }
    } else {
      visitPackage(full, seen, out);
    }
  }
}

function visitPackage(packageDir, seen, out) {
  let real;
  try {
    real = realpathSync(packageDir);
  } catch {
    real = packageDir;
  }
  if (seen.has(real)) return;
  seen.add(real);
  out.push(packageDir);
  listPackageDirs(join(packageDir, "node_modules"), seen, out);
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

// lockfile 路徑「node_modules/a/node_modules/@b/c」→ 套件名稱「@b/c」
function nameFromLockPath(lockPath) {
  const marker = "node_modules/";
  return lockPath.slice(lockPath.lastIndexOf(marker) + marker.length);
}

function main() {
  if (!existsSync(NODE_MODULES)) {
    console.error("找不到 node_modules。請先執行 npm ci --ignore-scripts 再檢查。");
    process.exitCode = 1;
    return;
  }

  let lockPackages = null;
  if (existsSync(LOCKFILE)) {
    lockPackages = readJson(LOCKFILE).packages ?? null;
  }
  if (lockPackages === null) {
    console.warn("警告：讀不到 package-lock.json 的 packages 欄位，只檢查已安裝的套件，也無法確認「只在開發時用」的條件。");
  }

  /** @type {{ name: string, version: string, license: string, lockPath: string, source: string }[]} */
  const records = [];

  const packageDirs = [];
  listPackageDirs(NODE_MODULES, new Set(), packageDirs);
  const installedLockPaths = new Set();
  for (const dir of packageDirs) {
    const lockPath = toPosix(relative(ROOT, dir));
    installedLockPaths.add(lockPath);
    const manifestPath = join(dir, "package.json");
    if (!existsSync(manifestPath)) {
      records.push({ name: nameFromLockPath(lockPath), version: "?", license: "", lockPath, source: "已安裝（缺 package.json）" });
      continue;
    }
    let manifest;
    try {
      manifest = readJson(manifestPath);
    } catch {
      records.push({ name: nameFromLockPath(lockPath), version: "?", license: "", lockPath, source: "已安裝（package.json 讀不懂）" });
      continue;
    }
    records.push({
      name: typeof manifest.name === "string" ? manifest.name : nameFromLockPath(lockPath),
      version: typeof manifest.version === "string" ? manifest.version : "?",
      license: licenseOf(manifest),
      lockPath,
      source: "已安裝",
    });
  }

  let lockOnlyCount = 0;
  if (lockPackages !== null) {
    for (const [lockPath, entry] of Object.entries(lockPackages)) {
      if (lockPath === "" || !lockPath.includes("node_modules/")) continue;
      if (entry.link === true) continue; // 指向本機資料夾的連結，不是第三方套件
      if (installedLockPaths.has(lockPath)) continue;
      lockOnlyCount += 1;
      records.push({
        name: typeof entry.name === "string" ? entry.name : nameFromLockPath(lockPath),
        version: typeof entry.version === "string" ? entry.version : "?",
        license: licenseOf(entry),
        lockPath,
        source: "lockfile（這台電腦沒裝）",
      });
    }
  }

  const failures = [];
  const conditionalHits = new Map(); // label → { rule, packages: Set }
  const byLicense = new Map(); // license → { packages: Set, status }

  for (const record of records) {
    const id = `${record.name}@${record.version}`;
    const shownLicense = record.license === "" ? "（沒寫授權）" : record.license;
    let status;
    const excluded = excludedReason(record.name);

    if (excluded !== null) {
      status = "不採用";
      failures.push(`${id}：${excluded}（${record.source}，${record.lockPath}）`);
    } else if (record.license !== "" && isAllowed(record.license)) {
      status = "允許";
    } else {
      const rule = record.license === "" ? undefined : CONDITIONAL.find((item) => item.match(record.name));
      if (rule === undefined || !isAllowed(record.license, rule.extraLicenses)) {
        status = "不允許";
        failures.push(`${id}：${shownLicense}（${record.source}，${record.lockPath}）`);
      } else {
        const problems = [];
        if (rule.devOnly) {
          const entry = lockPackages?.[record.lockPath];
          if (entry === undefined) problems.push("lockfile 沒有這個套件，無法確認只在開發時使用");
          else if (entry.dev !== true) problems.push("lockfile 顯示它不是只在開發時使用（可能會進正式環境）");
        }
        if (rule.condition) {
          const why = rule.condition();
          if (why !== null) problems.push(why);
        }
        if (problems.length > 0) {
          status = "條件不成立";
          failures.push(`${id}：${shownLicense}（${record.source}）→ ${problems.join("；")}`);
        } else {
          status = "有條件允許";
          if (!conditionalHits.has(rule.label)) conditionalHits.set(rule.label, { rule, packages: new Set() });
          conditionalHits.get(rule.label).packages.add(`${id}（${record.license}）`);
        }
      }
    }

    const key = `${shownLicense}\u0000${status}`;
    if (!byLicense.has(key)) byLicense.set(key, { license: shownLicense, status, packages: new Set() });
    byLicense.get(key).packages.add(id);
  }

  // ---- 摘要表 ----
  const rows = [...byLicense.values()].sort(
    (a, b) => b.packages.size - a.packages.size || a.license.localeCompare(b.license),
  );
  // 中文字在終端機佔兩格，補白要照顯示寬度算才會對齊
  const displayWidth = (text) => [...text].reduce((sum, char) => sum + (char.codePointAt(0) >= 0x2e80 ? 2 : 1), 0);
  const padEnd = (text, width) => text + " ".repeat(Math.max(0, width - displayWidth(text)));
  const width = Math.max(4, ...rows.map((row) => displayWidth(row.license)));
  console.log("授權檢查摘要");
  console.log(`已安裝套件 ${packageDirs.length} 個資料夾；lockfile 裡這台電腦沒裝的套件 ${lockOnlyCount} 個。`);
  console.log("");
  console.log(`${padEnd("授權", width)}  套件數  結果`);
  console.log(`${"-".repeat(width)}  ${"-".repeat(6)}  ${"-".repeat(10)}`);
  for (const row of rows) {
    console.log(`${padEnd(row.license, width)}  ${String(row.packages.size).padStart(6)}  ${row.status}`);
  }
  console.log("（套件數以「名稱@版本」計，同一版本裝在多處只算一次。）");

  if (conditionalHits.size > 0) {
    console.log("");
    console.log("有條件允許的套件與理由：");
    for (const { rule, packages } of conditionalHits.values()) {
      console.log(`- ${rule.label}：${rule.reason}`);
      for (const pkg of [...packages].sort()) console.log(`    ${pkg}`);
    }
  }
  const unusedRules = CONDITIONAL.filter((rule) => !conditionalHits.has(rule.label));
  if (unusedRules.length > 0) {
    console.log("");
    console.log(`提醒：這些有條件允許的項目目前沒有用到，可考慮從清單移除：${unusedRules.map((rule) => rule.label).join("、")}`);
  }

  // ---- 第三方授權聲明 ----
  const noticeFailures = [];
  const expectedNotices = noticePackages(lockPackages);
  const staleShipped = SHIPPED_DEV_PACKAGES.filter((item) => !expectedNotices.some((pkg) => pkg.name === item.name));
  if (lockPackages !== null && staleShipped.length > 0) {
    console.log("");
    console.log(`提醒：SHIPPED_DEV_PACKAGES 裡的這些套件已經不在 package-lock.json，可考慮從清單移除：${staleShipped.map((item) => item.name).join("、")}`);
  }
  const noticesPath = join(ROOT, NOTICES_FILE);
  const fonts = findGoogleFonts(ROOT);
  // 讀不到 lockfile 時上面已經警告過，沒有清單可以比對
  if (lockPackages !== null && !existsSync(noticesPath)) {
    noticeFailures.push(`找不到 ${NOTICES_FILE}`);
  } else if (lockPackages !== null) {
    const noticesText = readFileSync(noticesPath, "utf8");
    const { missing, extra } = noticesProblems(noticesText, expectedNotices);
    if (missing.length > 0) noticeFailures.push(`${NOTICES_FILE} 沒有列到：${missing.join("、")}`);
    if (extra.length > 0) noticeFailures.push(`${NOTICES_FILE} 列了已經不用的：${extra.join("、")}`);
    noticeFailures.push(...fontNoticeProblems(noticesText, fonts, readLicenseText));
  }

  console.log("");
  if (failures.length > 0) {
    console.error(`不通過：${failures.length} 個套件的授權不符合政策，或是不採用的套件。`);
    for (const line of failures.sort()) console.error(`- ${line}`);
    console.error("處理方式：換掉這個套件；或確認授權後，把它加進 scripts/check-licenses.mjs 的 CONDITIONAL 並寫明理由。");
    process.exitCode = 1;
  } else {
    console.log("通過：所有套件的授權都符合政策。");
  }
  if (noticeFailures.length > 0) {
    console.error("不通過：第三方授權聲明和 package-lock.json 對不上。");
    for (const line of noticeFailures) console.error(`- ${line}`);
    console.error("處理方式：執行 npm run notices 重新產生，再一起 commit。");
    process.exitCode = 1;
  } else if (lockPackages !== null) {
    console.log(`通過：${NOTICES_FILE} 列出了全部 ${expectedNotices.length} 個套件的授權（正式相依，加上內容會送到瀏覽器的開發套件）。`);
    if (fonts.length > 0) console.log(`通過：${NOTICES_FILE} 附上了自託管字型（${fonts.join("、")}）的著作權與授權全文。`);
  }
}

// 直接執行才跑檢查；被測試檔 import 時只提供上面 export 的函式。
function isRunDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SCRIPT_PATH);
  } catch {
    return false;
  }
}

if (isRunDirectly()) main();
