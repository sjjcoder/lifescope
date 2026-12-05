import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function TermsOfServicePage() {
  return (
    <>
      <Navbar />
      <main className="flex-1 pt-24 pb-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="glass-card p-5 sm:p-8">
            <h1 className="text-2xl font-bold mb-6">服務條款 (Terms of Service)</h1>
            
            {/* 易讀標準 §3：白話、一句話不超過 40 字。改寫只換說法，內容與承諾不變。 */}
            <div className="space-y-6 text-base" style={{ color: "var(--text-secondary)" }}>
              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>1. 服務聲明</h2>
                <p className="leading-relaxed">
                  本平台（LifeScope）是開發者獨立製作、原始碼公開的技術專案。
                  站上的試算工具、圖表和數字結果，都是用數學模型和歷史資料模擬算出來的。
                  所有功能對使用者完全免費，沒有付費牆，也沒有訂閱方案。
                  結果只供個人財務規劃和技術交流參考。
                </p>
                <p className="leading-relaxed mt-3">
                  本站不向使用者收取任何費用。
                  <strong>本站不放廣告、聯盟推薦連結（包括券商開戶推薦）或任何第三方商業連結。</strong>
                  <strong>本站也不接受贊助或捐款。</strong>
                  開發者不會因為任何人使用本站，直接或間接從使用者或其他人那裡拿到任何報酬。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>2. 免責聲明（重要）</h2>
                <p className="leading-relaxed">
                  本平台<strong>絕不提供任何特定金融商品的買賣建議、投資分析或推薦</strong>。
                  本平台也不是《證券投資信託及顧問法》所規範的任何一種投資顧問服務。
                  所有結果都是依照你自己輸入的假設算出來的數學模擬。
                  這些結果不保證未來實際的投資績效。
                  投資有風險。請自己查證，並承擔所有投資決定的最終結果與責任。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>3. 資料準確性</h2>
                <p className="leading-relaxed">
                  本站四個分頁的試算，都用了簡化的假設。
                  包括「複利試算」、「目標回推」和「租屋或買房」。
                  「1,000 種未來試算（蒙地卡羅）」也一樣。
                  例如：通膨率固定不變、用統計分布模擬市場報酬。
                  也沒有算到意外支出，以及買賣房屋的交易成本。
                  部分分頁的結果下方有更詳細的說明，例如「這個試算怎麼算」。
                </p>
                <p className="leading-relaxed mt-3">
                  真實世界的財務狀況更複雜，例如稅制變更、法規修改和突發事件。
                  本平台的結果無法涵蓋所有變數，請不要把它當成唯一的決策依據。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>4. 服務修改與終止</h2>
                <p className="leading-relaxed">
                  本平台是個人的原始碼公開作品。
                  我們保留隨時修改、暫停或終止部分或全部功能的權利，不需要事先通知。
                  本平台不保證服務會永久存在，也不保證伺服器一直穩定。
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
