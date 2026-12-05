// 畫面上「會被別處提到」的按鈕與分頁名稱，集中在這裡。
// 首頁的「三步驟」、錯誤訊息、頁尾連結都引用同一份字串，確保說明裡寫的就是畫面上真的那顆按鈕
// （Scope 易讀標準 v1 §3：首頁的「三步驟」要對應畫面上真的按鈕名稱）。改名時只改這裡。

/** 首頁與導覽列進入試算頁的主按鈕 */
export const START_BUTTON_LABEL = "開始試算";

/** 試算頁的四個分頁（圖示另外加，這裡只放文字） */
export const TAB_LABELS = {
  basic: "複利試算",
  goal: "目標回推",
  mc: "1,000 種未來試算",
  housing: "租屋或買房",
} as const;

export const TAB_ICONS = {
  basic: "📈",
  goal: "🎯",
  mc: "🎲",
  housing: "🏠",
} as const;

/** 試算頁上方共用設定區的標題 */
export const SHARED_SETTINGS_LABEL = "基本設定";

/** 複利試算分頁左側面板的標題 */
export const BASIC_PANEL_LABEL = "現況與收支設定";

/** 複利試算右側「幾年後可以財務自由」那張卡片的標題（首頁三步驟會提到它） */
export const FIRE_CARD_LABEL = "預計可以財務自由（提早退休）";

/** 「1,000 種未來試算」的執行按鈕 */
export const MC_RUN_BUTTON_LABEL = "開始 1,000 種未來試算";

/** 「1,000 種未來試算」的兩個階段按鈕 */
export const PHASE_LABELS = {
  accumulation: "💪 工作存錢期",
  decumulation: "🌴 退休花用期",
} as const;
