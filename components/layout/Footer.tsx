import Link from "next/link";
import { SITE, FAMILY_HUB, otherFamilyTools } from "@/lib/site";
import { TAB_LABELS } from "@/lib/labels";

// 頁尾連結：字 ≥ 16px、整列 ≥ 44px 高，手指點得到；顏色用 --text-secondary（深色頁尾上 6:1 以上）
const footerLinkClass = "text-sm inline-flex items-center min-h-11 transition-colors hover:text-[var(--accent-primary)]";
const footerLinkStyle = { color: "var(--text-secondary)" } as const;

export default function Footer() {
  // 同一位開發者的其他免費工具（不含 LifeScope 自己、不含還沒有網址的）
  const familyTools = otherFamilyTools();

  return (
    <footer className="mt-auto border-t" style={{ background: "var(--bg-secondary)", borderColor: "var(--border-subtle)" }}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8">
          {/* Brand */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 rounded-lg flex items-center justify-center text-sm" style={{ background: "var(--gradient-button)" }}>
                <span className="font-bold" style={{ color: "var(--text-on-gradient)" }}>L</span>
              </div>
              <span className="font-bold text-base" style={{ color: "var(--text-primary)" }}>
                Life<span style={{ color: "var(--accent-primary)" }}>Scope</span>
              </span>
            </div>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              用機率思維，規劃你的財務人生。
            </p>
            <p className="text-sm mt-2" style={{ color: "var(--text-secondary)" }}>
              by{" "}
              <a
                href={SITE.github.profileUrl}
                target="_blank"
                rel="noreferrer author"
                className={footerLinkClass}
                style={{ color: "var(--text-primary)" }}
              >
                {SITE.author.name}
              </a>
            </p>
          </div>

          {/* Links */}
          <div>
            <h2 className="font-semibold text-base mb-2" style={{ color: "var(--text-primary)" }}>功能</h2>
            {/* 用 Link 不用 <a>：試算頁本身也有這個頁尾，<a> 會整頁重新載入，使用者剛填的數字全部消失。
                Link 只換網址的 ?tab=，試算頁會依它切分頁，並自己把畫面捲回最上面（見 app/simulator/page.tsx）。 */}
            <ul className="space-y-2">
              <li><Link href="/simulator" className={footerLinkClass} style={footerLinkStyle}>{TAB_LABELS.basic}</Link></li>
              <li><Link href="/simulator?tab=goal" className={footerLinkClass} style={footerLinkStyle}>{TAB_LABELS.goal}</Link></li>
              <li><Link href="/simulator?tab=mc" className={footerLinkClass} style={footerLinkStyle}>{TAB_LABELS.mc}</Link></li>
              <li><Link href="/simulator?tab=housing" className={footerLinkClass} style={footerLinkStyle}>{TAB_LABELS.housing}</Link></li>
            </ul>
          </div>

          {/* 同一位開發者的其他免費工具：名單來自 lib/site.ts 的 family（family.json 的靜態副本），連結不帶追蹤參數 */}
          <div>
            <h2 className="font-semibold text-base mb-2" style={{ color: "var(--text-primary)" }}>{FAMILY_HUB.name}</h2>
            <ul className="space-y-2">
              {familyTools.map((tool) => (
                <li key={tool.id}>
                  <a href={tool.url} target="_blank" rel="noopener noreferrer" className={footerLinkClass} style={footerLinkStyle}>
                    {/* 字和箭頭包在同一個 span，換行時箭頭跟著字走，不會被 flex 推到最右邊 */}
                    <span>
                      {tool.name}
                      {tool.kind !== "網站" && `（${tool.kind}）`}
                      <span aria-hidden="true">&nbsp;↗</span>
                    </span>
                    <span className="sr-only">（另開新視窗）</span>
                  </a>
                </li>
              ))}
              <li>
                <a href={SITE.hubUrl} target="_blank" rel="noopener noreferrer" className={footerLinkClass} style={footerLinkStyle}>
                  看全部工具
                  <span aria-hidden="true">&nbsp;↗</span>
                  <span className="sr-only">（另開新視窗）</span>
                </a>
              </li>
            </ul>
          </div>

          {/* Legal */}
          <div>
            <h2 className="font-semibold text-base mb-2" style={{ color: "var(--text-primary)" }}>法律資訊</h2>
            <ul className="space-y-2">
              <li><Link href="/privacy" className={footerLinkClass} style={footerLinkStyle}>隱私權政策</Link></li>
              <li><Link href="/terms" className={footerLinkClass} style={footerLinkStyle}>服務條款</Link></li>
              {/* 網站用到的開源套件（Chart.js、React、Next.js…）的著作權聲明與授權全文：正式建置會拿掉套件註解裡的聲明，
                  MIT 等授權要求散布時附上，所以集中在這個檔案（scripts/generate-notices.mjs 產生，check:licenses 檢查有沒有漏） */}
              <li><a href="/third-party-notices.txt" className={footerLinkClass} style={footerLinkStyle}>第三方套件授權</a></li>
            </ul>
          </div>

          {/* Developer */}
          <div className="md:col-span-1">
            <h2 className="font-semibold text-base mb-2" style={{ color: "var(--text-primary)" }}>開發者資訊</h2>
            <ul className="space-y-2">
              <li><a href={SITE.github.repoUrl} target="_blank" rel="noreferrer" className={footerLinkClass} style={footerLinkStyle}>GitHub 原始碼</a></li>
            </ul>
          </div>
        </div>

        {/* Developer Claim & Disclaimer：聲明是要讓人讀的，字 ≥ 16px、用 --text-secondary */}
        <div className="mt-8 pt-6 border-t space-y-4" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="p-4 rounded-xl" style={{ background: "rgba(139, 92, 246, 0.05)", border: "1px solid rgba(139, 92, 246, 0.2)" }}>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              <span className="font-semibold" style={{ color: "var(--accent-secondary)" }}>開發者聲明：</span>
              {/* 易讀標準 §3：一句話不超過 40 字 */}
              本工具由開發者在業餘時間獨立製作，是網頁前端技術的實作練習。本站完全非營利，不收使用費，也沒有付費牆。
              <strong style={{ color: "var(--text-primary)" }}>不放任何廣告、聯盟推薦或第三方商業連結，也不接受贊助。</strong>
              開發者不因任何使用行為獲得報酬。發現錯誤、有改進建議或想交流技術，都歡迎留言。留言請到 GitHub 的問題回報頁（Issue）。
            </p>
          </div>

          <div className="p-4 rounded-xl" style={{ background: "rgba(245, 158, 11, 0.08)", border: "1px solid rgba(245, 158, 11, 0.2)" }}>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              <span className="font-semibold" style={{ color: "var(--accent-warning)" }}>免責聲明：</span>
              本工具只做數字計算與情境試算。結果都依你自己輸入的假設算出，不代表未來實際的投資績效。
              本站不提供任何特定金融商品的買賣建議、投資分析或推薦。本站也不是《證券投資信託及顧問法》所規範的投資顧問服務。
              投資有風險，請自行判斷，並承擔所有投資決定的結果。
            </p>
          </div>
          <p className="text-xs mt-4 text-center" style={{ color: "var(--text-secondary)" }}>
            © {new Date().getFullYear()} LifeScope. 原始碼採 PolyForm Noncommercial 授權（僅供非商業使用）。
          </p>
        </div>
      </div>
    </footer>
  );
}
