// 畫面顏色（淺色／深色／跟隨系統）的設定值與讀寫。
//
// 顏色本身全部在 app/globals.css：沒有 data-theme 時跟著作業系統的 prefers-color-scheme，
// <html data-theme="light|dark"> 時用使用者選的那一套。這裡只負責「記住使用者選了什麼」。
// 純函式的部分（parseThemeChoice、THEME_INIT_SCRIPT）不碰 React，tests/theme.test.ts 直接驗證。
// 只用可抹除的 TypeScript 語法（Node 測試直接執行）。

export type ThemeChoice = "light" | "dark" | "system";

/** localStorage 的鍵名。只存 "light" 或 "dark"；選「跟隨系統」就把它刪掉。 */
export const THEME_STORAGE_KEY = "lifescope_theme";

export const THEME_OPTIONS: ReadonlyArray<{ value: ThemeChoice; label: string }> = [
  { value: "light", label: "淺色" },
  { value: "dark", label: "深色" },
  { value: "system", label: "跟隨系統" },
];

/** 存起來的值可能被手動改壞、或是別的版本留下的：只認 "light"、"dark"，其他一律當成「跟隨系統」。 */
export function parseThemeChoice(raw: unknown): ThemeChoice {
  return raw === "light" || raw === "dark" ? raw : "system";
}

/**
 * 放在 <head> 最前面、瀏覽器解析 HTML 時就同步執行的小程式：畫面還沒畫出來就把 data-theme 設好，
 * 不會先閃一下錯的顏色（Next.js 文件「Preventing flash before hydration」的 Themes 做法）。
 * 和 parseThemeChoice 同一套規則：只接受 light／dark；讀不到 localStorage（隱私模式、被封鎖）就什麼都不做。
 */
export const THEME_INIT_SCRIPT =
  `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});` +
  `if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

/** 把選擇套到 <html>：「跟隨系統」就拿掉 data-theme，交給 CSS 的 prefers-color-scheme。 */
export function applyThemeChoice(choice: ThemeChoice, root: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void }): void {
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}

// ---- 給 React useSyncExternalStore 用的小型 store（同一頁有兩個切換鈕時保持一致；其他分頁改了也跟著變） ----

const listeners = new Set<() => void>();
// 這一頁裡使用者剛選的值。localStorage 被封鎖時寫不進去，就靠它讓按鈕狀態和畫面一致。
let sessionChoice: ThemeChoice | null = null;

function readStoredChoice(): ThemeChoice {
  try {
    return parseThemeChoice(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function getThemeChoice(): ThemeChoice {
  if (typeof window === "undefined") return "system";
  return sessionChoice ?? readStoredChoice();
}

/** 伺服器端與 hydration 時的快照：一律「跟隨系統」，hydration 後再換成存起來的值。 */
export function getServerThemeChoice(): ThemeChoice {
  return "system";
}

export function subscribeThemeChoice(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== THEME_STORAGE_KEY) return;
    // 另一個分頁改了顏色：這一頁也跟著換
    sessionChoice = null;
    applyThemeChoice(readStoredChoice(), document.documentElement);
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function setThemeChoice(choice: ThemeChoice): void {
  sessionChoice = choice;
  try {
    if (choice === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // 存不進去（隱私模式等）：這次瀏覽仍然有效，只是下次打開會回到「跟隨系統」
  }
  applyThemeChoice(choice, document.documentElement);
  listeners.forEach((listener) => listener());
}
