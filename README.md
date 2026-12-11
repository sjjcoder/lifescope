# LifeScope 動態理財與退休模擬平台 🎲

**LifeScope** 是一個完全在瀏覽器裡執行的「人生財務沙盤推演器」。
有別於市面上傳統的固定複利計算機，本專案導入 **蒙地卡羅演算法 (Monte Carlo Simulation)**，一次試算 1,000 種股市波動與歷史大股災的情境，幫助使用者看清「錢提早用完的機率」。所有計算都在使用者自己的裝置上完成，財務資料不會上傳。

> 💡 **Project Showcase / 火力展示專案**  
> 本專案為開發者於業餘時間獨立思考、設計與建置，作為 **Next.js 前端框架** 與 **瀏覽器端運算（Web Worker）** 的實作練習。
> 本系統 100% 免費、非營利、沒有商業化意圖。原始碼公開，採 [PolyForm Noncommercial](LICENSE) 授權（僅供非商業使用）。

---

## 🚀 核心功能 (Features)

1. **基礎複利試算與人生時間軸 (Basic Projection & Life Events)**
   - 高流暢度的動態滑桿參數調整。
   - **自訂重大事件**：獨家實作人生重大事件時間軸模組，可讓使用者自由加入單年度的意外收支（例如買車、結婚、生子或收到遺產），並在圖表上以事件標記（可以點，點了會跳到那個事件的設定）與提示框呈現；提示框顯示的就是「用表格看」的同一列數字，收入中斷每一年、保險理賠後實際計入的金額都對得上。
   - 採用 Chart.js 畫資產增長面積圖（canvas）。
2. **🎯 退休目標倒推規劃 (FIRE Goal Planner)**
   - **逆向推演算法**：輸入理想的資產目標與年限，系統會自動反推達成計畫所需的「每月最低應投資金額」以及「需要達成的年化報酬率」，協助逆向規劃財務目標。
3. **⚖️ 財務槓桿策略與信貸模擬 (Financial Leverage)**
   - 支援模擬取得低利率信貸進行投資套利的策略。
   - 系統會自動從「月投資額」中扣除本息還款，並支援「定期循環續借」的真實財務運作邏輯。
4. **🧬 人生路徑發展與經濟規模開支 (Life Path Stages)**
   - 劃分「年輕養成期」、「家庭壯年期」與「退休空巢期」三大人生階段。
   - 引進經濟學的**家庭規模開支遞減模型 (Family Multipliers)**，自動根據各階段家庭成員人數動態調整開支乘數，提供更貼近真實家庭生涯的現金流估算。
5. **💼 進階：手續費與保險 (Fees & Insurance)**
   - **摩擦損耗模型**：可設定 0.1% ~ 3% 的交易手續費、ETF 內扣費用及稅務摩擦，模擬真實投資組合的獲利折損。
   - **保險防禦機制 (Insurance Overlay)**：每月支付固定保費規避「人生中斷型財務黑天鵝事件」，大幅提升整體策略的穩健度。
6. **🏠 買房 vs 租屋決策引擎 (Housing vs Renting)**
   - 房貸本息攤還精密計算，支援自訂房貸寬限期。
   - 交叉對比「租屋全數投資」與「買房繳房貸並持有房產」在不同比較年期下（滑桿 5 ~ 50 年，數字框最多 80 年）的淨資產黃金交叉點。
7. **🎲 蒙地卡羅壓力測試 (Monte Carlo Stress Test)**
   - **瀏覽器端運算**：在 Web Worker 裡跑 1,000 條隨機路徑，計算時畫面不卡住，財務參數不離開使用者的裝置。
   - **Fan Chart (扇形信心區間圖)**：視覺化呈現 P10 到 P90 的財富區間。
   - **歷史災難與隨機崩盤 (Scenario Overlay & Jump Diffusion)**：獨家支援內建百年間的真實災難劇本（1929 經濟大蕭條、達康泡沫、2008 金融海嘯）與隨機跳躍擴散崩盤模型，可由使用者自由拖拉「劇本爆發時機」，徹底測試退休現金流的生存機率。

---

## 🛠️ 技術棧 (Tech Stack)

### Frontend (User Interface)
* **Framework**: React 19 + Next.js 16 (App Router)
* **Styling**: Tailwind CSS + 原生 CSS Variables (Design Tokens)
* **Themes**: 深色、淺色兩套顏色（`app/globals.css`），預設跟著作業系統，導覽列可切換「淺色／深色／跟隨系統」；每一組文字與底色都 ≥ 4.5:1，開關（開、關兩種狀態）、選中的按鈕與分頁邊框、焦點框、次要按鈕外框、滑桿軌道都 ≥ 3:1（`npm run check:contrast` 印出完整對照表）
* **Visualization**: Chart.js 4（MIT；只註冊用到的元件，不用 react-chartjs-2 之類的包裝套件）。圖、提示框、「用表格看」的表格都從 `lib/chartData.ts` 的同一個 model 算出來；canvas 的顏色由 `lib/chartTheme.ts` 讀 CSS 變數，切換淺色／深色、作業系統換主題、列印時都會重畫，每一個顏色都在 `npm run check:contrast` 量過（字 ≥ 4.5:1，線條與格線 ≥ 3:1）。提示框點一下、手指點、滑鼠滑過或鍵盤 ← → 都會出現，金額不拆成兩行；窄螢幕（寬度 < 40rem，手機或放大 200%）不疊在圖上，改放在圖的下方。Chart.js 的建立、換資料、主題重畫與每張圖的線在 `lib/chartLifecycle.ts`、`lib/chartDatasets.ts`，`npm test` 用真的 Chart.js 加假的 canvas 驗證。每張圖上方都有「用表格看」按鈕，可以改看同一份數字的表格（金額單位：萬）。2026-12 從 Recharts 換過來（Recharts 不符合本專案的開源選用條件），`npm run check:licenses` 會擋它（以及同一批維護者的 `@recharts/*`）再被裝回來
* **Third-party Notices**: 正式建置會拿掉套件註解裡的著作權聲明，所以網站用到的開源套件（Chart.js、React、Next.js…）的授權全文集中在 `public/third-party-notices.txt`，頁尾「第三方套件授權」連過去。只在建置時安裝、但內容會進網站的開發套件也要列（目前是 tailwindcss：它的 preflight 重設樣式原樣併進網站的 CSS），清單在 `scripts/check-licenses.mjs` 的 `SHIPPED_DEV_PACKAGES`。自託管的字型（Inter，由 next/font/google 在建置時下載）也列在裡面，附字型檔本身的著作權聲明與 SIL OFL 1.1 全文（`licenses/OFL-1.1.txt`），`npm run check:licenses` 會掃原始碼用到哪些字型並檢查。升版本或加套件後執行 `npm run notices` 重新產生；`npm run check:licenses` 會檢查有沒有漏
* **Input Ranges**: 金額欄位最多 1,000 兆元（`lib/money.ts`）；百分比與年數欄位各有自己的範圍（`lib/defaults.ts`，例如報酬率 0～20%、通膨 0～10%、借款利率最多 16%、比較年數最多 80 年，理由寫在檔案裡）。滑桿旁的數字框可以打超過滑桿的數字，但不超過這個範圍；人生事件的年份（第 1～50 年）、收入中斷的年數（1～10 年）與人生階段的結束年（1～50）也有範圍。載入劇本時夾進同一個範圍（換成整數時照試算引擎計算事件年份的規則，舊存檔算出來的年份不變），數字不會大到變成科學記號，也不會讓分頁卡住
* **Money Readout**: 每個金額輸入框下方即時顯示白話讀數（例如「= 1,250 萬元」）；螢幕閱讀器在聚焦數字框時唸出讀數，按 −／+ 時唸出欄位名稱和新的數字
* **State Management**: React Hooks (useState, useMemo, useCallback) + Client-side LocalStorage Persistence
* **Hosting**: Vercel（只提供靜態頁面與程式檔，沒有伺服器端運算）

### Monte Carlo Engine (In-Browser)
* **Engine**: `lib/montecarlo.ts`（TypeScript，可指定亂數種子重現結果）
* **Execution**: Web Worker（`lib/montecarlo.worker.ts`），不佔用畫面的主執行緒
* **Return Math**: 年報酬換月報酬一律用 `annualToMonthlyRate()`（有效月利率 (1+r)^(1/12)−1）；貸款維持名目年利率 ÷ 12
* **Tests**: `npm test`（Node 24 內建的 `node --test`），並與原本的 Python／NumPy 引擎對照（`scripts/mc_parity.py` 產生比對基準）
* **Legacy**: 舊的 AWS Lambda 版本（`backend/monte_carlo`）網站已不再呼叫。程式碼暫時留在 repo 裡，`scripts/mc_parity.py` 還用它產生比對基準（見 [`backend/README.md`](backend/README.md)）；網站執行時完全不會用到它

---

## 🏗️ 系統架構圖 (System Architecture)

```mermaid
graph TB
    subgraph "Vercel（只提供頁面與程式檔）"
        Static[Next.js Build Output]
    end

    subgraph "使用者的瀏覽器"
        UI[Next.js Client Components]
        State[React State & localStorage]
        Worker[Web Worker: lib/montecarlo.ts]
        Chart[Chart.js 圖表（canvas）]
    end

    Static -- 下載頁面與程式 --> UI
    UI -- 1. postMessage 參數 --> Worker
    Worker -- 2. 產生 1,000 條路徑與股災情境 --> Worker
    Worker -- 3. 回傳百分位 P10–P90 與成功率 --> UI
    UI -- 4. 畫出扇形圖 --> Chart
    UI <--> State
```

財務參數只在瀏覽器裡流動，不會送到任何伺服器。

---

## ▲ 部署到 Vercel

網站是純前端，不需要後端或資料庫。

1. 在 Vercel 按 **Add New → Project**，匯入這個 GitHub repo（`sjjcoder/lifescope`）。
2. **Framework Preset** 選 Next.js（通常會自動偵測）。
3. **Node.js Version**：到 Project Settings → Build and Deployment 選 **24.x**。Next.js 16 最低需要 Node 20.9；本機開發與測試用的是 Node 24。
4. **Build Command** 維持預設的 `next build`（等同 `npm run build`），**Install Command** 也維持預設。`.npmrc` 已設定 `ignore-scripts=true`，安裝時不會執行套件的 install 腳本。
5. **Environment Variables：目前不需要設定任何環境變數。** 舊的 `NEXT_PUBLIC_MC_API_URL` 已不再使用；如果專案設定裡還有，可以刪掉（見 [`.env.example`](.env.example)）。
6. 按 **Deploy**。完成後打開網址，到「1,000 種未來試算」分頁按一次試算，確認結果正常出現。

部署前，可以先在本機跑一次完整檢查：

```bash
npm ci
npm run lint
npx tsc --noEmit
npm test
npm run check:licenses
npm run build
```

**舊的 AWS Lambda**：網站已改在瀏覽器裡計算，不再呼叫 `backend/monte_carlo` 的 Lambda 與 API Gateway。新版上線、確認試算正常後，可以把它們下線（下線前先確認沒有其他地方在用）。

---

## 🧑‍💻 開發者聲明 & 聯絡方式

本工具由開發者於下班時間基於技術熱忱獨立建置。

**合規宣告**：
* 本站不向使用者收取使用費用，所有試算功能完整開放、無付費牆、無訂閱方案。
* **不放置廣告、聯盟推薦連結（包括券商開戶推薦）或任何第三方商業連結，不接受贊助或捐款。** 開發者不因任何使用行為直接或間接獲得報酬。
* 網站本身僅為觀念驗證 (PoC) 與前端工程（瀏覽器端運算）之技術展示名片。

如果您對本系統的架構設計、前端渲染優化有任何指教，或發現了系統 Bug，非常歡迎透過 [GitHub Issue](https://github.com/sjjcoder/lifescope/issues) 與我交流。

> **免責聲明**：本工具僅提供客觀數據運算與情境模擬，不代表未來實際投資績效。本站不提供任何特定金融商品之買賣建議，亦不構成投資顧問服務。投資有風險，使用者應自行判斷並承擔所有投資決策之結果。

