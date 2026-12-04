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
            
            <div className="space-y-6 text-base" style={{ color: "var(--text-secondary)" }}>
              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>1. 資料收集與儲存</h2>
                <p className="leading-relaxed">
                  本站為對使用者免費、原始碼公開之技術專案，我們不會主動收集您的個人敏感識別資訊，亦無建置雲端會員資料庫。
                  您所輸入的各項財務參數（如：現有資產、月收支、投資比例等）及儲存的專屬劇本，僅會以匿名型式暫時儲存於您個人裝置之瀏覽器中（localStorage）。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>2. 資料的傳輸與運算</h2>
                <p className="leading-relaxed">
                  所有的「複利試算」、「目標回推」、「租屋或買房」與「1,000 種未來試算（蒙地卡羅模擬）」，都完全在您的瀏覽器裡計算。
                  您輸入的財務參數不會傳送到任何伺服器。
                  如同一般網站服務，網站主機（Vercel）的基礎設施可能會短暫保留含 IP 位址的連線記錄以維護服務安全，但這些記錄不含您輸入的財務參數。
                  網站字型由本站自行提供，瀏覽頁面時不會向第三方字型服務發出請求。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>3. Cookie 與類似技術</h2>
                <p className="leading-relaxed">
                  為了提供「劇本存檔」功能以及維持您偏好設定的運作，我們使用了瀏覽器的 Web Storage 技術。若您清除瀏覽器快取，暫存在您裝置上的劇本將會被移除。我們未導入任何第三方追蹤型廣告 Cookie。
                </p>
              </section>
            </div>
            
            <div className="mt-8 pt-6 border-t border-dashed" style={{ borderColor: "var(--border-subtle)" }}>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                最後更新日期：2026年9月
              </p>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
