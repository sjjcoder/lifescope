// 試算頁的分頁列（app/simulator/page.tsx）：哪個分頁、網址的 ?tab= 怎麼跟著換、方向鍵換到哪一頁、
// 網址變了要不要把畫面帶回最上面。
// 純函式、只用可抹除的 TypeScript 語法：tests/simulatorTabs.test.ts 直接用 `node --test` 驗證
// （頁面是 .tsx，node 載入不了，以前只能用正則讀原始碼，抓不到時序上的問題）。

export type TabId = "basic" | "goal" | "mc" | "housing";
export const TAB_ORDER: readonly TabId[] = ["basic", "goal", "mc", "housing"];

/** 網址的 ?tab= → 分頁；沒有或看不懂就是複利試算（basic） */
export function tabFromParam(value: string | null): TabId {
  return value === "housing" || value === "mc" || value === "goal" ? value : "basic";
}

/**
 * 用分頁列換到 id 時，網址應該改成的 query（不含「?」）。和目前的網址一樣就回傳 null（不用改）。
 * basic 刪掉 tab（和頁尾「複利試算」連結的 /simulator 同一個網址），其他分頁設成 ?tab=id；其他參數原樣保留。
 */
export function tabQueryFor(currentSearch: string, id: TabId): string | null {
  const current = currentSearch.replace(/^\?/, "");
  const params = new URLSearchParams(current);
  if (id === "basic") params.delete("tab");
  else params.set("tab", id);
  const query = params.toString();
  return query === current ? null : query;
}

/** 分頁列的方向鍵（WAI-ARIA tabs pattern）：左右循環、Home 第一個、End 最後一個；其他鍵回傳 null（不處理） */
export function nextTabIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/**
 * 網址的 query 變了（React 已經 commit），這次變更是不是分頁列自己改的？
 * - pending：分頁列最後一次用 history.replaceState 寫進網址的 query（還沒確認 commit），沒有就是 null
 * - locationQuery：現在 window.location 的 query（不含「?」）
 * - committedQuery：這次 commit 的 searchParams
 *
 * 判斷方式：分頁列寫的網址如果還是現在的網址（location 和 pending 一樣），這次變更就是分頁列造成的，不捲動。
 * 分頁列每次 replaceState 都會同步改 location；頁尾 Link 導覽則在 commit 時改寫 location。兩者都早於 effect 執行，
 * 所以看 location 就知道「最近一次」改網址的是誰。
 * pending 只在 commit 到它自己那份 query 時才清掉。
 *
 * 曾經的問題：只拿 pending 和 committedQuery 比，再一律清掉 pending。快速按兩下方向鍵時，
 * 第一下的 commit 和它的 effect 之間如果夾了第二下，第一個 commit 被誤判成「頁尾連結」，焦點被拉回前一個分頁、畫面捲到最上面。
 * 也不能改成記一整組 pending 再逐一刪掉：兩下被 React 合併成一次 commit 時，中間那份永遠不會 commit、一直留著，
 * 之後頁尾連到那個網址時會被誤判成分頁列自己改的，點了像沒反應。
 */
export function classifyTabUrlChange(
  pending: string | null,
  locationQuery: string,
  committedQuery: string,
): { fromTabButton: boolean; nextPending: string | null } {
  const fromTabButton = pending !== null && pending === locationQuery;
  const nextPending = !fromTabButton || pending === committedQuery ? null : pending;
  return { fromTabButton, nextPending };
}
