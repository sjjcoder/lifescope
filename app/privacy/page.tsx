import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function PrivacyPolicyPage() {
  return (
    <>
      <Navbar />
      <main className="flex-1 pt-24 pb-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="glass-card p-5 sm:p-8">
            <h1 className="text-2xl font-bold mb-6">隱私權政策 (Privacy Policy)</h1>
            
            {/* 易讀標準 §3：白話、一句話不超過 40 字。改寫只換說法，內容與承諾不變。 */}
            <div className="space-y-6 text-base" style={{ color: "var(--text-secondary)" }}>
              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>1. 資料收集與儲存</h2>
                <p className="leading-relaxed">
                  本站是免費、原始碼公開的技術專案。
                  我們不會主動收集足以認出你身分的敏感個人資料。
                  本站沒有會員制度，也沒有雲端會員資料庫。
                </p>
                <p className="leading-relaxed mt-3">
                  你輸入的財務數字和存下的劇本，只會存在你自己裝置的瀏覽器裡。
                  財務數字包括現有資產、每月收支、投資比例等。
                  這些資料不記名，存在瀏覽器的 localStorage（本機儲存空間）裡。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>2. 資料的傳輸與運算</h2>
                <p className="leading-relaxed">
                  本站所有試算都在你的瀏覽器裡完成。
                  包括「複利試算」、「目標回推」和「租屋或買房」。
                  「1,000 種未來試算（蒙地卡羅）」也一樣。
                  你輸入的數字不會傳到任何伺服器。
                </p>
                <p className="leading-relaxed mt-3">
                  網站主機（Vercel）可能會短暫留下連線紀錄，裡面有 IP 位址。
                  這是為了維護服務安全，紀錄裡沒有你輸入的數字。
                  網站字型由本站自己提供，看網頁時不會連到別家的字型服務。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>3. Cookie 與類似技術</h2>
                <p className="leading-relaxed">
                  本站用瀏覽器的 Web Storage 功能，存下你的劇本和偏好設定。
                  清除瀏覽器的網站資料後，存在你裝置上的劇本會一起被刪掉。
                  我們沒有使用任何第三方的追蹤型廣告 Cookie。
                </p>
              </section>
            </div>

            <div className="mt-8 pt-6 border-t border-dashed" style={{ borderColor: "var(--border-subtle)" }}>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                最後更新日期：2026年12月
              </p>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
