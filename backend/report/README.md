# LifeScope 離線個人報告工具

把網站上四個分頁（複利試算、目標回推、蒙地卡羅、租買比較）的結果，用同一組參數排成一份 A4 PDF。
這是在自己電腦上離線執行的個人工具：參數檔留在本機，不上傳、不收費，也不對外販售。
和網站一樣遵守不營利的承諾（不收費、不放廣告、不接受贊助）。

## 需求

- Python 3.12、`numpy`、`matplotlib`、`reportlab`（`pip install numpy matplotlib reportlab`）
- 中文字型：Windows 直接用微軟正黑體；其他系統裝 Noto Sans CJK，或用環境變數 `LIFESCOPE_FONT` 指到 .ttf/.ttc

## 用法

```bash
cd backend/report
python generate.py --sample                 # 用 sample_order.json 產生範例
python generate.py my_plan.json -o out.pdf  # 用自己的參數檔產生報告
```

## 參數檔格式

見 [sample_order.json](sample_order.json)（檔名沿用舊名，內容就是一份參數範例）。欄位名稱與網站的劇本 JSON（`lib/scenarios.ts` 的 `Scenario`）一致，
所以在網站上「儲存劇本」再匯出的內容，可以直接貼進來。

| 區塊 | 對應 | 必填 |
|---|---|---|
| `client.name` | 封面上的名字 | 否 |
| `params` | `BasicParams`（複利試算頁的所有欄位） | 是 |
| `isLeverageEnabled` | 槓桿開關（網站上是獨立 state） | 否，預設關 |
| `lifeStages` | 人生階段 | 否，預設三段 |
| `goal.targetAssets` / `goal.targetYears` | 目標回推 | 否，預設 3,000 萬 / 20 年 |
| `mcParams` | `MCParams`（蒙地卡羅頁） | 否 |
| `housingParams` | `HousingParams`；省略就不出第 4 節 | 否 |
| `seed` | 隨機種子，同參數同種子結果可重現 | 否 |

## 報告內容

1. 封面 + 一頁看懂（四個關鍵數字、參數表、免責）
2. 複利試算：資產曲線、每五年里程碑表
3. 目標回推：三條補齊的路（提高投入 / 提高報酬 / 延長年限）
4. 壓力測試：三個情境的扇形圖 + 並排比較。情境為「無崩盤」、參數檔選的劇本（未選則用 2000+2008 雙擊）、1929 大恐慌
5. 租屋 vs 買房：淨資產曲線與黃金交叉年
6. 附錄：模型假設、隨機種子、免責

## 檔案

| 檔案 | 用途 |
|---|---|
| `engine.py` | `lib/calculator.ts` 的 Python 移植；蒙地卡羅直接 import `../monte_carlo/lambda_function.py` |
| `charts.py` | matplotlib 圖表，調色盤沿用 dataviz 參考色 |
| `pdf.py` | reportlab 版面 |
| `generate.py` | CLI 與各節的白話解讀 |
| `test_engine_parity.py` | 用原本的 TypeScript 計算器對數字（`python test_engine_parity.py`，需要 Node 24） |
| `test_order_input.py` | 參數檔的檢查（`python test_order_input.py`）：選填欄位（例如 `graceYears`）是 `null` 時用預設值；必填欄位是 `null` 或不是數字時，停下來並說出是哪個欄位 |

## 合規邊界

報告內所有文字只描述「這組參數」的數學結果。不出現任何金融商品名稱、不出現買賣、加碼、減碼、
進場、出場等字眼。新增解讀文字時維持這條線。
