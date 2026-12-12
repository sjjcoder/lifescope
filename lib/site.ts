// 對外連結與品牌資訊的單一設定來源。網域／GitHub 帳號／LINE 官方帳號確定後,只改這裡,
// metadata、OG、JSON-LD、sitemap、robots、頁尾連結全部會自動跟著更新。

// GitHub 帳號名稱 —— 改名時只需要改這一行(頁尾連結、作者 schema、@id 都由此衍生)。
// ⚠️ 改名後仍需手動處理的兩處:①README.md 裡的 GitHub 連結 ②git remote set-url
const GITHUB_USER = "sjjcoder";
const GITHUB_REPO = "lifescope";

// ── Scope 免費小工具名單 ─────────────────────────────────────────────
// 這是 sjjcoder.github.io/docs/family.json 的靜態副本(不在執行時抓取)。
// 名單有變動時,照那份檔案手動同步這裡。連結不帶追蹤參數,文案只介紹工具本身。
export interface FamilyTool {
  id: string;
  name: string;
  /** 一句話說明這個工具做什麼 */
  oneLine: string;
  /** 適合誰用 */
  forWho: string;
  /** 正式網址;空字串代表還沒上線,任何地方都不放連結 */
  url: string;
  /** 「網站」或「LINE 官方帳號」 */
  kind: string;
}

export const SELF_FAMILY_ID = "lifescope";

export const FAMILY_HUB = {
  name: "Scope 免費小工具",
  url: "https://sjjcoder.github.io/",
} as const;

export const FAMILY_TOOLS: readonly FamilyTool[] = [
  {
    id: "recscope",
    name: "幸運草記帳",
    oneLine: "親友一起記帳，自動算出誰該還誰多少。",
    forWho: "一起出遊、同住的室友、家庭共同開銷",
    url: "https://recscope.vercel.app/",
    kind: "網站",
  },
  {
    id: "lifescope",
    name: "LifeScope 退休試算",
    oneLine: "退休金夠不夠用？一次試算 1,000 種未來。",
    forWho: "想知道自己幾歲能退休、每月要存多少的人",
    url: "https://lifescope-three.vercel.app/",
    kind: "網站",
  },
  {
    id: "thescope",
    name: "Thescope 投資紀律提醒",
    oneLine: "記下你當初買的理由，大跌時提醒你回頭看，不給買賣建議。",
    forWho: "長期投資、容易被短期漲跌影響情緒的人",
    url: "https://line.me/R/ti/p/@534silxe",
    kind: "LINE 官方帳號",
  },
  {
    id: "trascope",
    name: "Trascope 歷史回測",
    oneLine: "用過去的資料試算你的投資規則，不預測未來、不推薦個股。",
    forWho: "想驗證定期定額或簡單規則在過去表現如何的人",
    // 正式網址確定後填入(與 family.json 同步)。空字串時頁尾、首頁、下一步卡片都不列這一項。
    url: "",
    kind: "網站",
  },
];

export const SITE = {
  name: "LifeScope",
  // LifeScope 自己的正式網址(綁定自訂網域後改成新網域即可,全站 SEO/OG/schema 會一起更新)。
  url: "https://lifescope-three.vercel.app",
  title: "LifeScope — 人生財務沙盤推演平台",
  // Google 搜尋結果與 LINE／Facebook 連結預覽都顯示這段，用白話寫（易讀標準 §3、§4 對照表）。
  description:
    "免費、原始碼公開的台灣退休試算。一次試算 1,000 種未來（蒙地卡羅），看看錢夠不夠用。免註冊、資料不上傳、手機可用、不提供投資建議。",
  locale: "zh_TW",

  github: {
    user: GITHUB_USER,
    profileUrl: `https://github.com/${GITHUB_USER}`,
    repoUrl: `https://github.com/${GITHUB_USER}/${GITHUB_REPO}`,
    issuesUrl: `https://github.com/${GITHUB_USER}/${GITHUB_REPO}/issues`,
  },

  // 開發者身份 —— AEO/GEO 的 author entity 錨點(讓 AI 答案引擎把作品歸屬到同一人)。
  // 各平台請一律使用同一個 name 字串,一致性是這件事唯一的複利。
  author: {
    name: "sjjcoder",
    url: `https://github.com/${GITHUB_USER}`,
  },

  // Scope 免費小工具入口網站(四個工具的總覽頁)。
  hubUrl: FAMILY_HUB.url,

  // 同一位開發者的免費工具名單。頁尾、首頁、模擬結果後的「下一步」都讀這裡。
  family: FAMILY_TOOLS,

  // Thescope LINE 官方帳號「加好友」連結。由 family 名單衍生,網址是空字串時相關入口會自動隱藏。
  thescopeLineUrl: FAMILY_TOOLS.find((tool) => tool.id === "thescope")?.url ?? "",
};

// 只列「別的」工具,而且要有網址才列(網址空字串 = 還沒上線,不放連結)。
export function otherFamilyTools(): readonly FamilyTool[] {
  return FAMILY_TOOLS.filter((tool) => tool.id !== SELF_FAMILY_ID && tool.url !== "");
}
